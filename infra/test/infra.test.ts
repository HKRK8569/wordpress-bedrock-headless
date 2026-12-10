import { Match, Template } from 'aws-cdk-lib/assertions';
import { App } from 'aws-cdk-lib/core';
import { expect, test } from 'vitest';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const dbName = 'testwordpress';
const app = new App({ context: { env: { sourceRepository: 'Example/WordPress', sourceBranch: 'release', dbName } } });
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const template = Template.fromStack(new InfraStack(app, 'TestStack', { cmsWebAclArn: waf.webAclArn, env: { account: '123456789012', region: 'ap-northeast-1' } }));

test('WordPress は設定された名前で作成されたデータベースに接続する', () => {
  template.hasResourceProperties('AWS::RDS::DBCluster', { DatabaseName: dbName });
  template.hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: Match.arrayWith([
      Match.objectLike({
        Name: 'WordPress',
        Environment: Match.arrayWith([{ Name: 'DB_NAME', Value: dbName }]),
      }),
    ]),
  });
});

test('WordPress は Aurora の起動を待ち、ALB はデータベースの準備状態を確認する', () => {
  const writer = template.getResourceId('AWS::RDS::DBInstance');
  template.hasResource('AWS::ECS::Service', { DependsOn: Match.arrayWith([writer]) });
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
    HealthCheckPath: '/healthz.php',
    Matcher: { HttpCode: '200' },
  });
});

test('WordPress はアップロードを非公開で保存し、公開用バケットでは配信用のコピーだけを管理できる', () => {
  const siteDomain = template.toJSON().Outputs.SiteDistributionDomainName.Value;
  const cmsDomain = template.toJSON().Outputs.CmsDistributionDomainName.Value;
  const [task] = Object.values(template.findResources('AWS::ECS::TaskDefinition'));
  const [taskRole] = task.Properties.TaskRoleArn['Fn::GetAtt'];
  template.hasResourceProperties('AWS::ECS::TaskDefinition', {
    ContainerDefinitions: Match.arrayWith([Match.objectLike({
      Name: 'WordPress',
      Environment: Match.arrayWith([
        { Name: 'WP_MEDIA_BUCKET', Value: { Ref: Match.stringLikeRegexp('^StorageMediaBucket') } },
        { Name: 'WP_PUBLIC_MEDIA_BUCKET', Value: { Ref: Match.stringLikeRegexp('^StoragePublicMediaBucket') } },
        { Name: 'WP_MEDIA_REGION', Value: 'ap-northeast-1' },
        { Name: 'WP_HOME', Value: { 'Fn::Join': ['', ['https://', cmsDomain]] } },
        { Name: 'WP_SITEURL', Value: { 'Fn::Join': ['', ['https://', cmsDomain, '/wp']] } },
        { Name: 'WP_MEDIA_URL', Value: { 'Fn::Join': ['', ['https://', siteDomain, '/media']] } },
      ]),
    })]),
  });

  const bucketArn = { 'Fn::GetAtt': [Match.stringLikeRegexp('^StorageMediaBucket'), 'Arn'] };
  const mediaArn = { 'Fn::Join': ['', [bucketArn, '/media/*']] };
  const publicBucketArn = { 'Fn::GetAtt': [Match.stringLikeRegexp('^StoragePublicMediaBucket'), 'Arn'] };
  template.hasResourceProperties('AWS::IAM::Policy', {
    Roles: [{ Ref: taskRole }],
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: Match.arrayWith(['s3:GetObject*', 's3:PutObject']),
          Resource: [bucketArn, mediaArn],
        }),
        Match.objectLike({
          Action: 's3:PutObjectAcl',
          Resource: mediaArn,
          Condition: { StringEquals: { 's3:x-amz-acl': 'bucket-owner-full-control' } },
        }),
        Match.objectLike({
          Action: 's3:ListBucket',
          Resource: publicBucketArn,
          Condition: { StringEquals: { 's3:prefix': 'media/uploads/' } },
        }),
        Match.objectLike({
          Action: ['s3:PutObject', 's3:DeleteObject'],
          Resource: { 'Fn::Join': ['', [publicBucketArn, '/media/uploads/*']] },
        }),
      ]),
    },
  });
});

test('WordPress への外部アクセスには CloudFront のプレフィックスリストとオリジン認証ヘッダーが必要', () => {
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', { Scheme: 'internal' });
  const albSecurityGroup = template.getResourceId('AWS::EC2::SecurityGroup', {
    Properties: { GroupDescription: Match.stringLikeRegexp('^Automatically created Security Group for ELB') },
  });
  template.hasResourceProperties('AWS::EC2::SecurityGroup', {
    GroupDescription: Match.stringLikeRegexp('^Automatically created Security Group for ELB'),
    SecurityGroupIngress: Match.absent(),
  });
  const ingress = Object.values(template.findResources('AWS::EC2::SecurityGroupIngress', {
    Properties: { GroupId: { 'Fn::GetAtt': [albSecurityGroup, 'GroupId'] } },
  }));
  expect(ingress).toHaveLength(1);
  expect(ingress[0].Properties).toMatchObject({
    FromPort: 80,
    ToPort: 80,
    SourcePrefixListId: 'pl-xxxxxxxx',
  });

  template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
    Port: 80,
    Protocol: 'HTTP',
    DefaultActions: [{ Type: 'fixed-response', FixedResponseConfig: { StatusCode: '403' } }],
  });
  template.resourceCountIs('AWS::ElasticLoadBalancingV2::ListenerRule', 1);
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
    Conditions: [{
      Field: 'http-header',
      HttpHeaderConfig: { HttpHeaderName: 'X-Cms-Origin-Verify', Values: [Match.anyValue()] },
    }],
    Actions: [{ Type: 'forward', TargetGroupArn: Match.anyValue() }],
  });
  template.hasResourceProperties('AWS::ECS::Service', {
    NetworkConfiguration: { AwsvpcConfiguration: { AssignPublicIp: 'DISABLED' } },
  });
});

test('プレフィックスリストの検索と設定済み接続 ARN でデプロイ時のパラメータを省ける', () => {
  const sourceConnectionArn = 'arn:aws:codeconnections:ap-northeast-1:123456789012:connection/44444444-4444-4444-4444-444444444444';
  const configuredApp = new App({
    context: {
      env: {
        dbName,
        sourceRepository: 'Example/WordPress',
        sourceBranch: 'release',
        sourceConnectionArn,
      },
    },
  });
  const configuredWaf = new EdgeWafStack(configuredApp, 'EdgeWafStack');
  const configuredTemplate = Template.fromStack(
    new InfraStack(configuredApp, 'ConfiguredStack', {
      cmsWebAclArn: configuredWaf.webAclArn,
      env: { account: '123456789012', region: 'ap-northeast-1' },
    }),
  );

  expect(configuredTemplate.toJSON().Parameters).not.toHaveProperty('CloudFrontPrefixListId');
  expect(configuredTemplate.toJSON().Parameters).not.toHaveProperty('SourceConnectionArn');
  expect(configuredApp.synth().manifest.missing).toEqual(expect.arrayContaining([
    expect.objectContaining({
      props: expect.objectContaining({
        region: 'ap-northeast-1',
        propertyMatch: { PrefixListName: 'com.amazonaws.global.cloudfront.origin-facing' },
      }),
    }),
  ]));
  configuredTemplate.hasResourceProperties('AWS::CodePipeline::Pipeline', {
    Stages: Match.arrayWith([Match.objectLike({
      Actions: Match.arrayWith([Match.objectLike({
        Configuration: Match.objectLike({ ConnectionArn: sourceConnectionArn }),
      })]),
    })]),
  });
});

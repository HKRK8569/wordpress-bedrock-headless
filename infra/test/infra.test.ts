import { Match, Template } from 'aws-cdk-lib/assertions';
import { App } from 'aws-cdk-lib/core';
import { expect, test } from 'vitest';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const dbName = 'testwordpress';
const app = new App({ context: { env: { dbName } } });
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const template = Template.fromStack(new InfraStack(app, 'TestStack', { cmsWebAclArn: waf.webAclArn }));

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
        { Name: 'WP_MEDIA_REGION', Value: { Ref: 'AWS::Region' } },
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
    SourcePrefixListId: { Ref: 'CloudFrontPrefixListId' },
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

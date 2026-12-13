import { Match, Template } from 'aws-cdk-lib/assertions';
import { App } from 'aws-cdk-lib/core';
import { expect, test } from 'vitest';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const app = new App({ context: { env: { sourceRepository: 'Example/WordPress', sourceBranch: 'release', dbName: 'testwordpress' } } });
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const template = Template.fromStack(new InfraStack(app, 'TestStack', { cmsWebAclArn: waf.webAclArn, env: { account: '123456789012', region: 'ap-northeast-1' } }));

test('WordPress と Git の変更は同じ QUEUED モードのパイプラインを起動する', () => {
  const pipelineId = template.getResourceId('AWS::CodePipeline::Pipeline');
  const buildId = template.getResourceId('AWS::CodeBuild::Project');
  template.hasResourceProperties('AWS::CodePipeline::Pipeline', {
    PipelineType: 'V2',
    ExecutionMode: 'QUEUED',
    Stages: [
      Match.objectLike({ Actions: [Match.objectLike({
        ActionTypeId: Match.objectLike({ Provider: 'CodeStarSourceConnection' }),
        Configuration: {
          ConnectionArn: { Ref: 'SourceConnectionArn' },
          FullRepositoryId: 'Example/WordPress',
          BranchName: 'release',
          DetectChanges: true,
        },
        OutputArtifacts: [{ Name: 'Source' }],
      })] }),
      Match.objectLike({ Actions: [Match.objectLike({
        ActionTypeId: Match.objectLike({ Provider: 'CodeBuild' }),
        Configuration: { ProjectName: { Ref: buildId } },
        InputArtifacts: [{ Name: 'Source' }],
      })] }),
    ],
  });

  const [task] = Object.values(template.findResources('AWS::ECS::TaskDefinition'));
  const [taskRole] = task.Properties.TaskRoleArn['Fn::GetAtt'];
  expect(task.Properties.ContainerDefinitions[0].Environment).toContainEqual({
    Name: 'WP_REBUILD_PIPELINE_NAME', Value: { Ref: pipelineId },
  });
  template.hasResourceProperties('AWS::IAM::Policy', {
    Roles: [{ Ref: taskRole }],
    PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({
      Action: 'codepipeline:StartPipelineExecution',
      Resource: { 'Fn::Join': ['', Match.arrayWith([':codepipeline:ap-northeast-1:123456789012:', { Ref: pipelineId }])] },
    })]) },
  });
});

test('CodePipeline の成果物だけが 7 日で期限切れになる', () => {
  const bucketId = template.getResourceId('AWS::S3::Bucket', {
    Properties: {
      LifecycleConfiguration: { Rules: [{ Status: 'Enabled', ExpirationInDays: 7 }] },
    },
  });
  template.hasResourceProperties('AWS::CodePipeline::Pipeline', {
    ArtifactStore: { Type: 'S3', Location: { Ref: bucketId } },
  });
});

test('CodeBuild はポート 80 で WordPress から記事を取得し、公開サイトのオリジンに配信する', () => {
  const [build] = Object.values(template.findResources('AWS::CodeBuild::Project'));
  const [wordpress] = Object.values(template.findResources('AWS::ECS::Service'));
  const appNetwork = wordpress.Properties.NetworkConfiguration.AwsvpcConfiguration;
  expect(build.Properties.VpcConfig.Subnets).toEqual(appNetwork.Subnets);
  template.hasResourceProperties('AWS::EC2::SecurityGroupIngress', {
    GroupId: appNetwork.SecurityGroups[0],
    SourceSecurityGroupId: build.Properties.VpcConfig.SecurityGroupIds[0],
    FromPort: 80,
    ToPort: 80,
    IpProtocol: 'tcp',
  });

  const siteDistributionId = template.getResourceId('AWS::CloudFront::Distribution', {
    Properties: { DistributionConfig: { CacheBehaviors: Match.arrayWith([Match.objectLike({ PathPattern: '/media/*' })]) } },
  });
  expect(build.Properties.Environment.EnvironmentVariables).toEqual(expect.arrayContaining([
    expect.objectContaining({ Name: 'WORDPRESS_URL', Value: 'http://wordpress.app.internal/' }),
    expect.objectContaining({ Name: 'SITE_BUCKET', Value: { Ref: expect.stringMatching(/^StorageSiteBucket/) } }),
    expect.objectContaining({ Name: 'SITE_DISTRIBUTION_ID', Value: { Ref: siteDistributionId } }),
  ]));
});

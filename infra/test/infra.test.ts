import { Match, Template } from 'aws-cdk-lib/assertions';
import { App } from 'aws-cdk-lib/core';
import { expect, test } from 'vitest';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const dbName = 'testwordpress';
const app = new App({ context: { env: { dbName } } });
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const template = Template.fromStack(new InfraStack(app, 'TestStack', { cmsWebAclArn: waf.webAclArn }));

test('WordPress connects to the database created from the configured name', () => {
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

test('WordPress waits for Aurora and ALB checks database readiness', () => {
  const writer = template.getResourceId('AWS::RDS::DBInstance');
  template.hasResource('AWS::ECS::Service', { DependsOn: Match.arrayWith([writer]) });
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', {
    HealthCheckPath: '/healthz.php',
    Matcher: { HttpCode: '200' },
  });
});

test('WordPress ingress requires the CloudFront prefix list and an origin header', () => {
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
    FromPort: 443,
    ToPort: 443,
    SourcePrefixListId: { Ref: 'CloudFrontPrefixListId' },
  });

  template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 1);
  template.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
    Port: 443,
    Protocol: 'HTTPS',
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

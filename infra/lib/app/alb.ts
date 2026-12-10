import * as ec2 from 'aws-cdk-lib/aws-ec2';
import type { FargateService } from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';
import { wordpressPort } from './ecs';

export const originHeaderName = 'X-Cms-Origin-Verify';

interface AlbProps {
  readonly vpc: ec2.IVpc;
  readonly cloudFrontPrefixListId: string;
  readonly originHeaderSecret: ISecret;
  readonly wordpressService: FargateService;
}

export function createAlb(scope: Construct, props: AlbProps) {
  const loadBalancer = new elbv2.ApplicationLoadBalancer(scope, 'Alb', {
    vpc: props.vpc,
    vpcSubnets: { subnetGroupName: 'App' },
    internetFacing: false,
  });
  // CloudFront VPC origins require an internet gateway attached to the VPC.
  loadBalancer.node.addDependency(props.vpc.selectSubnets({ subnetGroupName: 'Public' }).internetConnectivityEstablished);
  loadBalancer.connections.allowFrom(
    ec2.Peer.prefixList(props.cloudFrontPrefixListId),
    ec2.Port.HTTP,
    'CloudFront VPC origin HTTP',
  );

  const listener = loadBalancer.addListener('Http', {
    port: 80,
    protocol: elbv2.ApplicationProtocol.HTTP,
    open: false,
    defaultAction: elbv2.ListenerAction.fixedResponse(403),
  });

  listener.addTargets('WordPress', {
    priority: 1,
    conditions: [elbv2.ListenerCondition.httpHeader(originHeaderName, [
      // CloudFormation resolves the value when creating or updating the listener rule.
      props.originHeaderSecret.secretValue.unsafeUnwrap(),
    ])],
    port: wordpressPort,
    protocol: elbv2.ApplicationProtocol.HTTP,
    targets: [props.wordpressService],
    healthCheck: { path: '/healthz.php', healthyHttpCodes: '200' },
  });

  return { loadBalancer, listener };
}

import type { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import type { IApplicationListener, IApplicationLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { createCmsDistribution, createSiteDistribution } from './cloudfront';

interface EdgeProps {
  readonly siteBucket: IBucket;
  readonly mediaBucket: IBucket;
  readonly cmsLoadBalancer: IApplicationLoadBalancer;
  readonly cmsListener: IApplicationListener;
  readonly cmsOriginHeaderSecret: ISecret;
  readonly cmsWebAclArn: string;
}

export class Edge extends Construct {
  public readonly siteDistribution: Distribution;
  public readonly cmsDistribution: Distribution;

  constructor(scope: Construct, id: string, props: EdgeProps) {
    super(scope, id);

    this.siteDistribution = createSiteDistribution(this, {
      siteBucket: props.siteBucket,
      mediaBucket: props.mediaBucket,
    });
    this.cmsDistribution = createCmsDistribution(this, {
      loadBalancer: props.cmsLoadBalancer,
      listener: props.cmsListener,
      originHeaderSecret: props.cmsOriginHeaderSecret,
      webAclArn: props.cmsWebAclArn,
    });
  }
}

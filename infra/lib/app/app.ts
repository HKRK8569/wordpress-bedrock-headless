import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import type { FargateService } from 'aws-cdk-lib/aws-ecs';
import type { ApplicationLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { createAlb } from './alb';
import { createAurora } from './aurora';
import { createWordPress } from './ecs';
import { createAppSecrets } from './secrets';

interface AppProps {
  readonly vpc: IVpc;
  readonly databaseName: string;
  readonly cmsDomainName: string;
  readonly uploadsBucket: IBucket;
  readonly publicMediaBucket: IBucket;
  readonly mediaUrl: string;
  readonly albCertificateArn: string;
  readonly cloudFrontPrefixListId: string;
}

export class App extends Construct {
  public readonly loadBalancer: ApplicationLoadBalancer;
  public readonly originHeaderSecret: ISecret;
  public readonly wordpressService: FargateService;
  public readonly wordpressInternalUrl: string;

  constructor(scope: Construct, id: string, props: AppProps) {
    super(scope, id);

    const secrets = createAppSecrets(this);
    const database = createAurora(this, {
      vpc: props.vpc,
      databaseName: props.databaseName,
      credentials: secrets.databaseCredentials,
    });
    const wordpress = createWordPress(this, {
      vpc: props.vpc,
      database,
      databaseName: props.databaseName,
      databaseCredentials: secrets.databaseCredentials,
      authSecret: secrets.wordpressAuth,
      cmsDomainName: props.cmsDomainName,
      uploadsBucket: props.uploadsBucket,
      publicMediaBucket: props.publicMediaBucket,
      mediaUrl: props.mediaUrl,
    });

    this.originHeaderSecret = secrets.originHeader;
    this.wordpressService = wordpress.service;
    this.wordpressInternalUrl = wordpress.internalUrl;
    this.loadBalancer = createAlb(this, {
      vpc: props.vpc,
      certificateArn: props.albCertificateArn,
      cloudFrontPrefixListId: props.cloudFrontPrefixListId,
      originHeaderSecret: this.originHeaderSecret,
      wordpressService: this.wordpressService,
    });
  }
}

import type { IPipeline } from 'aws-cdk-lib/aws-codepipeline';
import { Port, type IConnectable, type IVpc } from 'aws-cdk-lib/aws-ec2';
import type { ContainerDefinition, FargateService } from 'aws-cdk-lib/aws-ecs';
import type { ApplicationListener, ApplicationLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import { createAlb } from './alb';
import { createAurora } from './aurora';
import { createWordPress, wordpressPort } from './ecs';
import { createAppSecrets } from './secrets';

interface AppProps {
  readonly vpc: IVpc;
  readonly databaseName: string;
  readonly uploadsBucket: IBucket;
  readonly publicMediaBucket: IBucket;
  readonly cloudFrontPrefixListId: string;
}

export class App extends Construct {
  public readonly loadBalancer: ApplicationLoadBalancer;
  public readonly listener: ApplicationListener;
  public readonly originHeaderSecret: ISecret;
  public readonly wordpressService: FargateService;
  public readonly wordpressInternalUrl: string;
  private readonly wordpressContainer: ContainerDefinition;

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
      uploadsBucket: props.uploadsBucket,
      publicMediaBucket: props.publicMediaBucket,
    });

    this.originHeaderSecret = secrets.originHeader;
    this.wordpressContainer = wordpress.container;
    this.wordpressService = wordpress.service;
    this.wordpressInternalUrl = wordpress.internalUrl;
    const { loadBalancer, listener } = createAlb(this, {
      vpc: props.vpc,
      cloudFrontPrefixListId: props.cloudFrontPrefixListId,
      originHeaderSecret: this.originHeaderSecret,
      wordpressService: this.wordpressService,
    });
    this.loadBalancer = loadBalancer;
    this.listener = listener;
  }

  public configurePublicUrls(cmsDomainName: string, siteDomainName: string): void {
    this.wordpressContainer.addEnvironment('WP_HOME', `https://${cmsDomainName}`);
    this.wordpressContainer.addEnvironment('WP_SITEURL', `https://${cmsDomainName}/wp`);
    this.wordpressContainer.addEnvironment('WP_MEDIA_URL', `https://${siteDomainName}/media`);
  }

  public connectSitePipeline(pipeline: IPipeline, build: IConnectable): void {
    this.wordpressService.connections.allowFrom(build, Port.tcp(wordpressPort), 'Site CodeBuild to WordPress');
    this.wordpressContainer.addEnvironment('WP_REBUILD_PIPELINE_NAME', pipeline.pipelineName);
    this.wordpressService.taskDefinition.addToTaskRolePolicy(new PolicyStatement({
      actions: ['codepipeline:StartPipelineExecution'],
      resources: [pipeline.pipelineArn],
    }));
  }
}

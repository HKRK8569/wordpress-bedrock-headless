import { PrefixList } from 'aws-cdk-lib/aws-ec2';
import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { App } from './app/app';
import { Edge } from './edge/edge';
import { Network } from './network/network';
import { Pipeline } from './pipeline/pipeline';
import { Storage } from './storage/storage';

interface InfraStackProps extends cdk.StackProps {
  readonly cmsWebAclArn: string;
  readonly sourceConnectionArn?: string;
}

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: InfraStackProps) {
    super(scope, id, props);

    const env = this.node.tryGetContext('env');
    const databaseName = env?.dbName;
    if (typeof databaseName !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(databaseName)) {
      throw new Error('CDK context env.dbName must be 1–64 alphanumeric characters and begin with a letter.');
    }

    const sourceRepository = env?.sourceRepository;
    if (typeof sourceRepository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(sourceRepository)) {
      throw new Error('CDK context env.sourceRepository must use the owner/repository format.');
    }
    const sourceBranch = env?.sourceBranch;
    if (typeof sourceBranch !== 'string' || sourceBranch.trim() === '') {
      throw new Error('CDK context env.sourceBranch must be a non-empty string.');
    }

    const network = new Network(this, 'Network');
    const storage = new Storage(this, 'Storage');

    const cloudFrontPrefixList = PrefixList.fromLookup(this, 'CloudFrontOriginFacing', {
      prefixListName: 'com.amazonaws.global.cloudfront.origin-facing',
    });
    const sourceConnectionArn = props.sourceConnectionArn ?? this.resolveSourceConnectionArn(env?.sourceConnectionArn);
    const app = new App(this, 'App', {
      vpc: network.vpc,
      databaseName,
      uploadsBucket: storage.uploadsBucket,
      publicMediaBucket: storage.publicMediaBucket,
      cloudFrontPrefixListId: cloudFrontPrefixList.prefixListId,
    });

    const edge = new Edge(this, 'Edge', {
      siteBucket: storage.siteBucket,
      mediaBucket: storage.publicMediaBucket,
      cmsLoadBalancer: app.loadBalancer,
      cmsListener: app.listener,
      cmsOriginHeaderSecret: app.originHeaderSecret,
      cmsWebAclArn: props.cmsWebAclArn,
    });

    app.configurePublicUrls(edge.cmsDistribution.distributionDomainName, edge.siteDistribution.distributionDomainName);

    const pipeline = new Pipeline(this, 'Pipeline', {
      vpc: network.vpc,
      wordpressUrl: app.wordpressInternalUrl,
      siteBucket: storage.siteBucket,
      siteDistribution: edge.siteDistribution,
      connectionArn: sourceConnectionArn,
      repository: sourceRepository,
      branch: sourceBranch,
    });
    app.connectSitePipeline(pipeline.codePipeline, pipeline.buildProject);

    new cdk.CfnOutput(this, 'AlbDnsName', { value: app.loadBalancer.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'SiteDistributionDomainName', { value: edge.siteDistribution.distributionDomainName });
    new cdk.CfnOutput(this, 'SiteDistributionId', { value: edge.siteDistribution.distributionId });
    new cdk.CfnOutput(this, 'CmsDistributionDomainName', { value: edge.cmsDistribution.distributionDomainName });
    new cdk.CfnOutput(this, 'SitePipelineName', { value: pipeline.codePipeline.pipelineName });
  }

  private resolveSourceConnectionArn(value: unknown): string {
    const pattern = /arn:[a-z0-9-]+:(codeconnections|codestar-connections):[a-z0-9-]+:[0-9]{12}:connection\/[A-Za-z0-9_-]+/;
    if (value == null) {
      return new cdk.CfnParameter(this, 'SourceConnectionArn', {
        description: 'ARN of an available AWS CodeConnections connection in the stack region',
        allowedPattern: pattern.source,
      }).valueAsString;
    }
    if (typeof value !== 'string' || value.match(pattern)?.[0] !== value) {
      throw new Error('CDK context env.sourceConnectionArn must be a valid AWS CodeConnections ARN.');
    }
    return value;
  }
}

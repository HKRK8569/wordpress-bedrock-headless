import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { App } from './app/app';
import { Edge } from './edge/edge';
import { Network } from './network/network';
import { Pipeline } from './pipeline/pipeline';
import { Storage } from './storage/storage';

interface InfraStackProps extends cdk.StackProps {
  readonly cmsWebAclArn: string;
}

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: InfraStackProps) {
    super(scope, id, props);

    const databaseName = this.node.tryGetContext('env')?.dbName;
    if (typeof databaseName !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(databaseName)) {
      throw new Error('CDK context env.dbName must be 1–64 alphanumeric characters and begin with a letter.');
    }

    const network = new Network(this, 'Network');
    const storage = new Storage(this, 'Storage');

    const cloudFrontPrefixListId = new cdk.CfnParameter(this, 'CloudFrontPrefixListId', {
      description: 'ID of com.amazonaws.global.cloudfront.origin-facing in the stack region',
      allowedPattern: 'pl-[0-9a-f]+',
    });
    const sourceConnectionArn = new cdk.CfnParameter(this, 'SourceConnectionArn', {
      description: 'ARN of an available AWS CodeConnections connection in the stack region',
      allowedPattern: 'arn:[a-z0-9-]+:(codeconnections|codestar-connections):[a-z0-9-]+:[0-9]{12}:connection/[0-9a-fA-F-]+',
    });
    const sourceRepository = new cdk.CfnParameter(this, 'SourceRepository', {
      description: 'Git repository in owner/repository format, using the original case',
      allowedPattern: '[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+',
    });
    const sourceBranch = new cdk.CfnParameter(this, 'SourceBranch', {
      description: 'Git branch to build and publish',
      default: 'main',
      minLength: 1,
    });

    const app = new App(this, 'App', {
      vpc: network.vpc,
      databaseName,
      uploadsBucket: storage.uploadsBucket,
      publicMediaBucket: storage.publicMediaBucket,
      cloudFrontPrefixListId: cloudFrontPrefixListId.valueAsString,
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
      connectionArn: sourceConnectionArn.valueAsString,
      repository: sourceRepository.valueAsString,
      branch: sourceBranch.valueAsString,
    });
    app.connectSitePipeline(pipeline.codePipeline, pipeline.buildProject);

    new cdk.CfnOutput(this, 'AlbDnsName', { value: app.loadBalancer.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'SiteDistributionDomainName', { value: edge.siteDistribution.distributionDomainName });
    new cdk.CfnOutput(this, 'SiteDistributionId', { value: edge.siteDistribution.distributionId });
    new cdk.CfnOutput(this, 'CmsDistributionDomainName', { value: edge.cmsDistribution.distributionDomainName });
    new cdk.CfnOutput(this, 'SitePipelineName', { value: pipeline.codePipeline.pipelineName });
  }
}

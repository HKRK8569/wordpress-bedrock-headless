import type { PipelineProject } from 'aws-cdk-lib/aws-codebuild';
import type { IDistribution } from 'aws-cdk-lib/aws-cloudfront';
import type { Pipeline as CodePipeline } from 'aws-cdk-lib/aws-codepipeline';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { createCodePipeline } from './codePipeline';
import { createSiteBuild } from './codebuild';

interface PipelineProps {
  readonly vpc: IVpc;
  readonly wordpressUrl: string;
  readonly siteBucket: IBucket;
  readonly siteDistribution: IDistribution;
  readonly connectionArn: string;
  readonly repository: string;
  readonly branch: string;
}

export class Pipeline extends Construct {
  public readonly buildProject: PipelineProject;
  public readonly codePipeline: CodePipeline;

  constructor(scope: Construct, id: string, props: PipelineProps) {
    super(scope, id);

    this.buildProject = createSiteBuild(this, {
      vpc: props.vpc,
      wordpressUrl: props.wordpressUrl,
      siteBucket: props.siteBucket,
      siteDistribution: props.siteDistribution,
    });
    this.codePipeline = createCodePipeline(this, {
      project: this.buildProject,
      connectionArn: props.connectionArn,
      repository: props.repository,
      branch: props.branch,
    });
  }
}

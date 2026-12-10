import type { IProject } from 'aws-cdk-lib/aws-codebuild';
import * as codepipeline from 'aws-cdk-lib/aws-codepipeline';
import { CodeBuildAction, CodeStarConnectionsSourceAction } from 'aws-cdk-lib/aws-codepipeline-actions';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Fn } from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

interface CodePipelineProps {
  readonly project: IProject;
  readonly connectionArn: string;
  readonly repository: string;
  readonly branch: string;
}

export function createCodePipeline(scope: Construct, props: CodePipelineProps): codepipeline.Pipeline {
  const pipeline = new codepipeline.Pipeline(scope, 'SitePipeline', {
    pipelineType: codepipeline.PipelineType.V2,
    executionMode: codepipeline.ExecutionMode.QUEUED,
    crossAccountKeys: false,
    usePipelineRoleForActions: true,
  });
  const source = new codepipeline.Artifact('Source');
  const repositoryParts = Fn.split('/', props.repository, 2);

  pipeline.addStage({
    stageName: 'Source',
    actions: [new CodeStarConnectionsSourceAction({
      actionName: 'Git',
      connectionArn: props.connectionArn,
      owner: repositoryParts[0],
      repo: repositoryParts[1],
      branch: props.branch,
      triggerOnPush: true,
      output: source,
    })],
  });
  // CDK adds codestar-connections:UseConnection when it binds the source action.
  pipeline.role.addToPrincipalPolicy(new PolicyStatement({
    actions: ['codeconnections:UseConnection'],
    resources: [props.connectionArn],
  }));
  pipeline.addStage({
    stageName: 'Publish',
    actions: [new CodeBuildAction({ actionName: 'BuildAndDeploy', project: props.project, input: source })],
  });

  return pipeline;
}

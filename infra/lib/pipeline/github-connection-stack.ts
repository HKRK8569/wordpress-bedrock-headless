import { CfnConnection } from 'aws-cdk-lib/aws-codeconnections';
import { CfnOutput, Fn, Stack } from 'aws-cdk-lib/core';
import type { StackProps } from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

interface GitHubConnectionStackProps extends StackProps {
  readonly connectionName: string;
}

export class GitHubConnectionStack extends Stack {
  public readonly connectionArn: string;

  constructor(scope: Construct, id: string, props: GitHubConnectionStackProps) {
    super(scope, id, props);

    const connection = new CfnConnection(this, 'GitHubConnection', {
      connectionName: props.connectionName,
      providerType: 'GitHub',
    });
    const output = new CfnOutput(this, 'GitHubConnectionArn', { value: connection.attrConnectionArn });
    this.connectionArn = Fn.getStackOutput(this.stackName, output.logicalId, this.region);
  }
}

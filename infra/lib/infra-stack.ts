import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { Network } from './network/network';

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    new Network(this, 'Network');
  }
}

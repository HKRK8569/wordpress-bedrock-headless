import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { Network } from './network/network';
import { Storage } from './storage/storage';

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    new Network(this, 'Network');
    new Storage(this, 'Storage');
  }
}

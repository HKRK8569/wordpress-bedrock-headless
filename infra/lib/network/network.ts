import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';
import { createVpc } from './vpc';

export class Network extends Construct {
  public readonly vpc: IVpc;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.vpc = createVpc(this, 'Vpc');
  }
}

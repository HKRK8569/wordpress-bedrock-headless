import type { IBucket } from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { createBuckets } from './s3';

export class Storage extends Construct {
  public readonly siteBucket: IBucket;
  public readonly mediaBucket: IBucket;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const { siteBucket, mediaBucket } = createBuckets(this);
    this.siteBucket = siteBucket;
    this.mediaBucket = mediaBucket;
  }
}

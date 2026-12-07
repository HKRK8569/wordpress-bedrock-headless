import type { IBucket } from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { createBuckets } from './s3';

export class Storage extends Construct {
  public readonly siteBucket: IBucket;
  public readonly uploadsBucket: IBucket;
  public readonly publicMediaBucket: IBucket;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    const buckets = createBuckets(this);
    this.siteBucket = buckets.siteBucket;
    this.uploadsBucket = buckets.uploadsBucket;
    this.publicMediaBucket = buckets.publicMediaBucket;
  }
}

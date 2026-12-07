import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

export function createBuckets(scope: Construct) {
  const bucketProps: s3.BucketProps = {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
  };

  return {
    siteBucket: new s3.Bucket(scope, 'SiteBucket', bucketProps),
    uploadsBucket: new s3.Bucket(scope, 'MediaBucket', bucketProps),
    publicMediaBucket: new s3.Bucket(scope, 'PublicMediaBucket', bucketProps),
  };
}

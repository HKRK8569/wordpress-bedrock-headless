import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import type { IApplicationListener, IApplicationLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';
import { originHeaderName } from '../app/alb';

interface SiteDistributionProps {
  readonly siteBucket: IBucket;
  readonly mediaBucket: IBucket;
}

interface CmsDistributionProps {
  readonly loadBalancer: IApplicationLoadBalancer;
  readonly listener: IApplicationListener;
  readonly originHeaderSecret: ISecret;
  readonly webAclArn: string;
}

export function createSiteDistribution(scope: Construct, props: SiteDistributionProps) {
  const indexRewrite = new cloudfront.Function(scope, 'SiteIndexRewrite', {
    runtime: cloudfront.FunctionRuntime.JS_2_0,
    code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
    const request = event.request;
    const path = request.uri;

    if (path.endsWith('/')) {
        request.uri = path + 'index.html';
    } else if (!path.slice(path.lastIndexOf('/') + 1).includes('.')) {
        request.uri = path + '/index.html';
    }

    return request;
}
`),
  });
  const mediaResponseHeaders = new cloudfront.ResponseHeadersPolicy(scope, 'MediaResponseHeaders', {
    customHeadersBehavior: {
      customHeaders: [{ header: 'Cache-Control', value: 'no-store', override: true }],
    },
  });

  return new cloudfront.Distribution(scope, 'SiteDistribution', {
    defaultBehavior: {
      origin: origins.S3BucketOrigin.withOriginAccessControl(props.siteBucket),
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      functionAssociations: [{ eventType: cloudfront.FunctionEventType.VIEWER_REQUEST, function: indexRewrite }],
    },
    additionalBehaviors: {
      '/media/*': {
        origin: origins.S3BucketOrigin.withOriginAccessControl(props.mediaBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        responseHeadersPolicy: mediaResponseHeaders,
      },
    },
  });
}

export function createCmsDistribution(scope: Construct, props: CmsDistributionProps) {
  const vpcOrigin = new cloudfront.VpcOrigin(scope, 'CmsVpcOrigin', {
    endpoint: cloudfront.VpcOriginEndpoint.applicationLoadBalancer(props.loadBalancer),
    httpPort: 80,
    protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
  });
  vpcOrigin.node.addDependency(props.listener);

  return new cloudfront.Distribution(scope, 'CmsDistribution', {
    webAclId: props.webAclArn,
    defaultBehavior: {
      origin: origins.VpcOrigin.withVpcOrigin(vpcOrigin, {
        customHeaders: { [originHeaderName]: props.originHeaderSecret.secretValue.unsafeUnwrap() },
      }),
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      // Forward the viewer protocol so WordPress can detect HTTPS over the private HTTP hop.
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_AND_CLOUDFRONT_2022,
    },
  });
}

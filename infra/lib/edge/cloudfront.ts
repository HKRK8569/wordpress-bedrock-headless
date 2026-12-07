import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import type { IApplicationLoadBalancer } from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';
import { originHeaderName } from '../app/alb';

interface DistributionDomain {
  readonly domainName: string;
  readonly certificateArn: string;
}

interface SiteDistributionProps extends DistributionDomain {
  readonly siteBucket: IBucket;
  readonly mediaBucket: IBucket;
}

interface CmsDistributionProps extends DistributionDomain {
  readonly loadBalancer: IApplicationLoadBalancer;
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
    domainNames: [props.domainName],
    certificate: Certificate.fromCertificateArn(scope, 'SiteCertificate', props.certificateArn),
    minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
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
  return new cloudfront.Distribution(scope, 'CmsDistribution', {
    domainNames: [props.domainName],
    certificate: Certificate.fromCertificateArn(scope, 'CmsCertificate', props.certificateArn),
    minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
    webAclId: props.webAclArn,
    defaultBehavior: {
      origin: new origins.LoadBalancerV2Origin(props.loadBalancer, {
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
        originSslProtocols: [cloudfront.OriginSslPolicy.TLS_V1_2],
        customHeaders: { [originHeaderName]: props.originHeaderSecret.secretValue.unsafeUnwrap() },
      }),
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      // WordPress uses the viewer's Host for canonical URLs and needs cookies and query strings.
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER,
    },
  });
}

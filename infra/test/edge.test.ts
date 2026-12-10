import { runInNewContext } from 'node:vm';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { CachePolicy, OriginRequestPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { App } from 'aws-cdk-lib/core';
import { expect, test } from 'vitest';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const app = new App({ context: { env: { sourceRepository: 'Example/WordPress', sourceBranch: 'release', dbName: 'testwordpress', adminAllowedCidrs: [] } } });
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const stack = new InfraStack(app, 'InfraStack', { cmsWebAclArn: waf.webAclArn, env: { account: '123456789012', region: 'ap-northeast-1' } });
const template = Template.fromStack(stack);

test('公開用 CloudFront は Astro のページとメディアをそれぞれの非公開 S3 オリジンに振り分ける', () => {
  const siteId = template.getResourceId('AWS::CloudFront::Distribution', {
    Properties: { DistributionConfig: { CacheBehaviors: Match.arrayWith([Match.objectLike({ PathPattern: '/media/*' })]) } },
  });
  const config = template.toJSON().Resources[siteId].Properties.DistributionConfig;
  expect(config.Aliases).toBeUndefined();
  expect(config.ViewerCertificate).toBeUndefined();
  const [siteOrigin, mediaOrigin] = config.Origins;
  expect(config.DefaultCacheBehavior.TargetOriginId).toBe(siteOrigin.Id);
  expect(config.DefaultCacheBehavior.FunctionAssociations).toHaveLength(1);
  expect(config.CacheBehaviors).toEqual([expect.objectContaining({
    PathPattern: '/media/*',
    TargetOriginId: mediaOrigin.Id,
    CachePolicyId: CachePolicy.CACHING_DISABLED.cachePolicyId,
  })]);
  expect(config.CacheBehaviors[0].FunctionAssociations).toBeUndefined();
  expect(siteOrigin.DomainName['Fn::GetAtt'][0]).toMatch(/^StorageSiteBucket/);
  expect(mediaOrigin.DomainName['Fn::GetAtt'][0]).toMatch(/^StoragePublicMediaBucket/);
  expect(siteOrigin.OriginAccessControlId).toBeDefined();
  expect(mediaOrigin.OriginAccessControlId).toBeDefined();
  expect(config.CacheBehaviors[0].ResponseHeadersPolicyId).toBeDefined();
  template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
    ResponseHeadersPolicyConfig: Match.objectLike({
      CustomHeadersConfig: { Items: [{ Header: 'Cache-Control', Value: 'no-store', Override: true }] },
    }),
  });
  template.resourcePropertiesCountIs('AWS::S3::BucketPolicy', {
    PolicyDocument: {
      Statement: Match.arrayWith([Match.objectLike({
        Action: 's3:GetObject',
        Principal: { Service: 'cloudfront.amazonaws.com' },
        Condition: {
          StringEquals: {
            'AWS:SourceArn': { 'Fn::Join': ['', Match.arrayWith([{ Ref: siteId }])] },
          },
        },
      })]),
    },
  }, 2);
});

test('公開サイトのビューアリクエスト関数はディレクトリ形式の URL を index.html に書き換える', () => {
  const [rewrite] = Object.values(template.findResources('AWS::CloudFront::Function'));
  const code = rewrite.Properties.FunctionCode;
  for (const [uri, expected] of [
    ['/', '/index.html'],
    ['/posts/42', '/posts/42/index.html'],
    ['/posts/42/', '/posts/42/index.html'],
    ['/_astro/app.css', '/_astro/app.css'],
    ['/404.html', '/404.html'],
  ]) {
    const request = { uri };
    runInNewContext(`${code}\nhandler(event);`, { event: { request } });
    expect(request.uri).toBe(expected);
  }
});

test('CMS 用 CloudFront は WAF と ALB のオリジン認証ヘッダーを使い、キャッシュを無効にする', () => {
  const listenerId = template.getResourceId('AWS::ElasticLoadBalancingV2::Listener');
  const albId = template.getResourceId('AWS::ElasticLoadBalancingV2::LoadBalancer');
  const vpcOriginId = template.getResourceId('AWS::CloudFront::VpcOrigin');
  template.hasResource('AWS::CloudFront::VpcOrigin', {
    DependsOn: Match.arrayWith([listenerId]),
    Properties: {
      VpcOriginEndpointConfig: {
        Arn: { Ref: albId },
        HTTPPort: 80,
        OriginProtocolPolicy: 'http-only',
      },
    },
  });
  const [listenerRule] = Object.values(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule'));
  const [headerValue] = listenerRule.Properties.Conditions[0].HttpHeaderConfig.Values;
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: {
      Aliases: Match.absent(),
      ViewerCertificate: Match.absent(),
      WebACLId: {
        'Fn::GetStackOutput': { StackName: 'EdgeWafStack', OutputName: 'WebAclArn', Region: 'us-east-1' },
      },
      Origins: [Match.objectLike({
        VpcOriginConfig: { VpcOriginId: { 'Fn::GetAtt': [vpcOriginId, 'Id'] } },
        OriginCustomHeaders: [{ HeaderName: 'X-Cms-Origin-Verify', HeaderValue: headerValue }],
      })],
      DefaultCacheBehavior: {
        AllowedMethods: Match.arrayWith(['POST']),
        CachePolicyId: CachePolicy.CACHING_DISABLED.cachePolicyId,
        OriginRequestPolicyId: OriginRequestPolicy.ALL_VIEWER_AND_CLOUDFRONT_2022.originRequestPolicyId,
        ViewerProtocolPolicy: 'redirect-to-https',
      },
    },
  });
});

test('CMS の Web ACL はデフォルトでアクセスを拒否し、IPv4 と IPv6 の許可リストを個別に使う', () => {
  const config = new App({
    context: { env: { adminAllowedCidrs: ['198.51.100.7/32', '2001:db8::1/128'] } },
  });
  const wafTemplate = Template.fromStack(new EdgeWafStack(config, 'ConfiguredWaf'));

  const ipv4 = wafTemplate.getResourceId('AWS::WAFv2::IPSet', {
    Properties: { Scope: 'CLOUDFRONT', IPAddressVersion: 'IPV4', Addresses: ['198.51.100.7/32'] },
  });
  const ipv6 = wafTemplate.getResourceId('AWS::WAFv2::IPSet', {
    Properties: { Scope: 'CLOUDFRONT', IPAddressVersion: 'IPV6', Addresses: ['2001:db8::1/128'] },
  });
  wafTemplate.hasResourceProperties('AWS::WAFv2::WebACL', {
    Scope: 'CLOUDFRONT',
    DefaultAction: { Block: {} },
    Rules: [Match.objectLike({
      Action: { Allow: {} },
      Statement: { OrStatement: { Statements: [
        { IPSetReferenceStatement: { Arn: { 'Fn::GetAtt': [ipv4, 'Arn'] } } },
        { IPSetReferenceStatement: { Arn: { 'Fn::GetAtt': [ipv6, 'Arn'] } } },
      ] } },
    })],
  });
  Template.fromStack(waf).resourcePropertiesCountIs('AWS::WAFv2::IPSet', { Addresses: [] }, 2);
});

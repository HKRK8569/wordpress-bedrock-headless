import { isIP } from 'node:net';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import { CfnOutput, Fn, Stack } from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

export class EdgeWafStack extends Stack {
  public readonly webAclArn: string;

  constructor(scope: Construct, id: string) {
    super(scope, id, { env: { region: 'us-east-1' } });

    const cidrs: unknown = this.node.tryGetContext('env')?.adminAllowedCidrs ?? [];
    if (!Array.isArray(cidrs) || !cidrs.every((cidr: unknown): cidr is string => typeof cidr === 'string')) {
      throw new Error('CDK context env.adminAllowedCidrs must be an array of CIDR strings.');
    }

    const ipv4: string[] = [];
    const ipv6: string[] = [];
    for (const cidr of cidrs) {
      const parts = /^(.+)\/([1-9][0-9]{0,2})$/.exec(cidr);
      const family = parts ? isIP(parts[1]) : 0;
      if (!parts || !family || Number(parts[2]) > (family === 4 ? 32 : 128)) {
        throw new Error(`Invalid admin CIDR in CDK context env.adminAllowedCidrs: ${cidr}`);
      }
      (family === 4 ? ipv4 : ipv6).push(cidr);
    }

    const ipv4Set = new wafv2.CfnIPSet(this, 'AdminIpv4', {
      scope: 'CLOUDFRONT',
      ipAddressVersion: 'IPV4',
      addresses: ipv4,
    });
    const ipv6Set = new wafv2.CfnIPSet(this, 'AdminIpv6', {
      scope: 'CLOUDFRONT',
      ipAddressVersion: 'IPV6',
      addresses: ipv6,
    });
    const visibility = { cloudWatchMetricsEnabled: true, sampledRequestsEnabled: false };
    const webAcl = new wafv2.CfnWebACL(this, 'CmsWebAcl', {
      scope: 'CLOUDFRONT',
      defaultAction: { block: {} },
      visibilityConfig: { ...visibility, metricName: 'WordPressCms' },
      rules: [{
        name: 'AllowAdminCidrs',
        priority: 0,
        action: { allow: {} },
        statement: {
          orStatement: {
            statements: [
              { ipSetReferenceStatement: { arn: ipv4Set.attrArn } },
              { ipSetReferenceStatement: { arn: ipv6Set.attrArn } },
            ],
          },
        },
        visibilityConfig: { ...visibility, metricName: 'AllowAdminCidrs' },
      }],
    });

    const output = new CfnOutput(this, 'WebAclArn', { value: webAcl.attrArn });
    this.webAclArn = Fn.getStackOutput(this.stackName, output.logicalId, this.region);
  }
}

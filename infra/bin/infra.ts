#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const app = new cdk.App();
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const infra = new InfraStack(app, 'InfraStack', {
  cmsWebAclArn: waf.webAclArn,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
infra.addStackDependency(waf);

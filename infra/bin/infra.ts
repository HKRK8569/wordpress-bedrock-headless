#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';

const app = new cdk.App();
const waf = new EdgeWafStack(app, 'EdgeWafStack');
const infra = new InfraStack(app, 'InfraStack', { cmsWebAclArn: waf.webAclArn });
infra.addStackDependency(waf);

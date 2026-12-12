#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { EdgeWafStack } from '../lib/edge/waf';
import { InfraStack } from '../lib/infra-stack';
import { GitHubConnectionStack } from '../lib/pipeline/github-connection-stack';

const app = new cdk.App();
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION,
};
const config = app.node.tryGetContext('env');
const connection = config?.sourceConnectionArn == null && config?.sourceConnectionName != null
  ? new GitHubConnectionStack(app, 'GitHubConnectionStack', {
      env,
      connectionName: config.sourceConnectionName,
    })
  : undefined;

const waf = new EdgeWafStack(app, 'EdgeWafStack');
const infra = new InfraStack(app, 'InfraStack', {
  cmsWebAclArn: waf.webAclArn,
  sourceConnectionArn: connection?.connectionArn,
  env,
});
infra.addStackDependency(waf);
if (connection) infra.addStackDependency(connection);

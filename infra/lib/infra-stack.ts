import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { App } from './app/app';
import { Network } from './network/network';
import { Storage } from './storage/storage';

export class InfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const databaseName = this.node.tryGetContext('env')?.dbName;
    if (typeof databaseName !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(databaseName)) {
      throw new Error('CDK context env.dbName must be 1–64 alphanumeric characters and begin with a letter.');
    }

    const network = new Network(this, 'Network');
    new Storage(this, 'Storage');

    const cmsDomainName = new cdk.CfnParameter(this, 'CmsDomainName', {
      description: 'WordPress domain name, without the scheme or path',
      allowedPattern: '[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+',
    });
    const albCertificateArn = new cdk.CfnParameter(this, 'AlbCertificateArn', {
      description: 'ARN of the ACM certificate for the ALB origin domain in the stack region',
    });
    const cloudFrontPrefixListId = new cdk.CfnParameter(this, 'CloudFrontPrefixListId', {
      description: 'ID of com.amazonaws.global.cloudfront.origin-facing in the stack region',
      allowedPattern: 'pl-[0-9a-f]+',
    });

    const app = new App(this, 'App', {
      vpc: network.vpc,
      databaseName,
      cmsDomainName: cmsDomainName.valueAsString,
      albCertificateArn: albCertificateArn.valueAsString,
      cloudFrontPrefixListId: cloudFrontPrefixListId.valueAsString,
    });

    new cdk.CfnOutput(this, 'AlbDnsName', { value: app.loadBalancer.loadBalancerDnsName });
  }
}

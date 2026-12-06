import { resolve } from 'node:path';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import { Platform } from 'aws-cdk-lib/aws-ecr-assets';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { IDatabaseCluster } from 'aws-cdk-lib/aws-rds';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { IgnoreMode } from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

const namespace = 'app.internal';
const serviceName = 'wordpress';
export const wordpressPort = 80;

interface WordPressProps {
  readonly vpc: IVpc;
  readonly database: IDatabaseCluster;
  readonly databaseName: string;
  readonly databaseCredentials: ISecret;
  readonly authSecret: ISecret;
  readonly cmsDomainName: string;
}

export function createWordPress(scope: Construct, props: WordPressProps) {
  const cluster = new ecs.Cluster(scope, 'Cluster', {
    vpc: props.vpc,
    defaultCloudMapNamespace: { name: namespace },
  });

  const task = new ecs.FargateTaskDefinition(scope, 'WordPressTask', {
    cpu: 512,
    memoryLimitMiB: 1024,
  });
  const cmsUrl = `https://${props.cmsDomainName}`;
  task.addContainer('WordPress', {
    image: ecs.ContainerImage.fromAsset(resolve(__dirname, '../../../apps/wordpress'), {
      platform: Platform.LINUX_AMD64,
      ignoreMode: IgnoreMode.DOCKER,
      exclude: ['.env', '.env.*', 'vendor', 'web/wp', 'web/app/uploads'],
    }),
    logging: ecs.LogDrivers.awsLogs({ streamPrefix: 'wordpress', logRetention: RetentionDays.ONE_MONTH }),
    portMappings: [{ containerPort: wordpressPort }],
    environment: {
      WP_ENV: 'production',
      WP_HOME: cmsUrl,
      WP_SITEURL: `${cmsUrl}/wp`,
      DB_HOST: props.database.clusterEndpoint.socketAddress,
      DB_NAME: props.databaseName,
    },
    secrets: {
      DB_USER: ecs.Secret.fromSecretsManager(props.databaseCredentials, 'username'),
      DB_PASSWORD: ecs.Secret.fromSecretsManager(props.databaseCredentials, 'password'),
      WP_AUTH_SECRET: ecs.Secret.fromSecretsManager(props.authSecret),
    },
  });

  const vpcSubnets = { subnetGroupName: 'App' };
  const service = new ecs.FargateService(scope, 'WordPressService', {
    cluster,
    taskDefinition: task,
    desiredCount: 1,
    minHealthyPercent: 100,
    circuitBreaker: { rollback: true },
    vpcSubnets,
    cloudMapOptions: { name: serviceName },
  });
  service.node.addDependency(props.vpc.selectSubnets(vpcSubnets).internetConnectivityEstablished);
  props.database.connections.allowDefaultPortFrom(service, 'WordPress to Aurora');

  // The service health check needs the Aurora writer to be available at first startup.
  const cfnService = service.node.defaultChild as ecs.CfnService;
  cfnService.node.addDependency(props.database);

  return { service, internalUrl: `http://${serviceName}.${namespace}` };
}

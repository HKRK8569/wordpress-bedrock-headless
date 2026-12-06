import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import { RemovalPolicy } from 'aws-cdk-lib/core';
import type { Construct } from 'constructs';

interface AuroraProps {
  readonly vpc: IVpc;
  readonly databaseName: string;
  readonly credentials: ISecret;
}

export function createAurora(scope: Construct, props: AuroraProps) {
  return new rds.DatabaseCluster(scope, 'Aurora', {
    vpc: props.vpc,
    vpcSubnets: { subnetGroupName: 'Db' },
    engine: rds.DatabaseClusterEngine.auroraMysql({
      version: rds.AuroraMysqlEngineVersion.VER_3_10_4,
    }),
    writer: rds.ClusterInstance.serverlessV2('Writer', { publiclyAccessible: false }),
    serverlessV2MinCapacity: 0.5,
    serverlessV2MaxCapacity: 2,
    defaultDatabaseName: props.databaseName,
    credentials: rds.Credentials.fromSecret(props.credentials),
    storageEncrypted: true,
    removalPolicy: RemovalPolicy.SNAPSHOT,
  });
}

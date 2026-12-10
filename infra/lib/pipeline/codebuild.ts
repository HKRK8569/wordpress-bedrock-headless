import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import type { IDistribution } from 'aws-cdk-lib/aws-cloudfront';
import type { IVpc } from 'aws-cdk-lib/aws-ec2';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import type { IBucket } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';
import toolchain from '../../../package.json';

interface SiteBuildProps {
  readonly vpc: IVpc;
  readonly wordpressUrl: string;
  readonly siteBucket: IBucket;
  readonly siteDistribution: IDistribution;
}

export function createSiteBuild(scope: Construct, props: SiteBuildProps): codebuild.PipelineProject {
  const subnets = { subnetGroupName: 'App' };
  const project = new codebuild.PipelineProject(scope, 'SiteBuild', {
    vpc: props.vpc,
    subnetSelection: subnets,
    environment: { buildImage: codebuild.LinuxBuildImage.STANDARD_8_0 },
    environmentVariables: {
      WORDPRESS_URL: { value: props.wordpressUrl },
      SITE_BUCKET: { value: props.siteBucket.bucketName },
      SITE_DISTRIBUTION_ID: { value: props.siteDistribution.distributionId },
    },
    buildSpec: codebuild.BuildSpec.fromObject({
      version: '0.2',
      phases: {
        install: {
          'runtime-versions': { nodejs: toolchain.volta.node },
          commands: [
            'cd "$CODEBUILD_SRC_DIR/apps/astro"',
            'npm install --global "$(node -p \'require("./package.json").packageManager\')"',
            'pnpm install --frozen-lockfile',
          ],
        },
        build: {
          commands: [
            'cd "$CODEBUILD_SRC_DIR/apps/astro"',
            'pnpm build',
            'test -f dist/client/index.html',
            'aws s3 sync dist/client/ "s3://$SITE_BUCKET/" --delete --only-show-errors',
            'aws cloudfront create-invalidation --distribution-id "$SITE_DISTRIBUTION_ID" --paths "/*"',
          ],
        },
      },
    }),
  });
  project.node.addDependency(props.vpc.selectSubnets(subnets).internetConnectivityEstablished);

  props.siteBucket.grantReadWrite(project);
  project.addToRolePolicy(new PolicyStatement({
    actions: ['cloudfront:CreateInvalidation'],
    resources: [props.siteDistribution.distributionArn],
  }));

  return project;
}

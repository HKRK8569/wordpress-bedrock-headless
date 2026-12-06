import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';

export function createAppSecrets(scope: Construct) {
  const generateSecretString = { passwordLength: 48, excludePunctuation: true };

  return {
    databaseCredentials: new Secret(scope, 'DatabaseCredentials', {
      generateSecretString: {
        ...generateSecretString,
        passwordLength: 40,
        secretStringTemplate: JSON.stringify({ username: 'wordpress' }),
        generateStringKey: 'password',
      },
    }),
    wordpressAuth: new Secret(scope, 'WordPressAuth', { generateSecretString }),
    originHeader: new Secret(scope, 'OriginHeader', { generateSecretString }),
  };
}

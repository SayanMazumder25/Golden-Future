import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'server/**/*', 'server.js', 'vite.config.js']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];

const js = require('@eslint/js'); const ts = require('typescript-eslint'); const globals = require('globals');
module.exports = ts.config({ignores:['dist/**']},js.configs.recommended,...ts.configs.recommended,{files:['**/*.ts'],languageOptions:{globals:globals.node},rules:{'@typescript-eslint/no-explicit-any':'off','@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_'}]}});

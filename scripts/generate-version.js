const fs = require('fs');
const path = require('path');
const { version } = require('../package.json');

fs.writeFileSync(path.join(__dirname, '..', 'src', 'pkjs', 'version.ts'), `export const VERSION = '${version}';\n`, 'utf8');

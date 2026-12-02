import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

// register the loader ESM of ts-node, only for dev
register('ts-node/esm', pathToFileURL('./'));

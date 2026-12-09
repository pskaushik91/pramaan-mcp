// Writes schemas/*.schema.json from the server's Zod schemas (SPEC §7.7, §7.8). `npm run schemas`.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileSchemas } from '../src/json-schemas';

const folder = path.resolve(import.meta.dirname, '../schemas');
mkdirSync(folder, { recursive: true });
for (const [name, text] of Object.entries(fileSchemas())) writeFileSync(path.join(folder, name), text);

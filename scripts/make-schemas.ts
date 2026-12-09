// Writes schemas/*.schema.json from the server's Zod schemas (SPEC §7.7, §7.8) and schemas/tools/*.output.schema.json from the
// built server's tool list (SPEC §14.9). `npm run schemas` (after `npm run build`).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileSchemas } from '../src/json-schemas';
import { toolOutputSchemas } from './tool-schemas.mjs';

const folder = path.resolve(import.meta.dirname, '../schemas');
mkdirSync(folder, { recursive: true });
for (const [name, text] of Object.entries(fileSchemas())) writeFileSync(path.join(folder, name), text);

// The output schema of each tool, from the built server (run `npm run build` first).
const toolsFolder = path.join(folder, 'tools');
mkdirSync(toolsFolder, { recursive: true });
for (const [name, text] of Object.entries(await toolOutputSchemas())) writeFileSync(path.join(toolsFolder, name), text);

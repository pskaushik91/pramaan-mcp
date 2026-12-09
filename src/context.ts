/** What a tool needs from the server: the configuration and the allowed folders in force for this call. */
import type { Config } from './config';

export interface ToolContext {
  config: Config;
  /** Allowed folders: the configured ones, then those the client offered as MCP roots. */
  folders: readonly string[];
  /** The folder `~` stands for. Defaults to the user's home folder. */
  homeFolder?: string;
}

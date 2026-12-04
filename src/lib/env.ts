export class ConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = 'ConfigurationError'; }
}
export function env(name: string) {
  const value = process.env[name];
  if (!value || value.startsWith('replace-with-')) throw new ConfigurationError(`Set ${name} in .env.local to a real value, then restart the application.`);
  return value;
}

type LogAttributes = Record<string, string | number | boolean | undefined>;
type LoggerClient = {
  logger: { info(message: string, attributes?: LogAttributes): void };
};

export const posthogLogger = {
  info(client: LoggerClient | undefined, message: string, attributes?: LogAttributes) {
    client?.logger.info(message, attributes);
  },
};

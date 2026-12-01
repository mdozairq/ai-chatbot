export interface Config {
  env: string;
  context: string;
  port: number;
  databases: {
    mongo_db: MongoDb;
  };
  admin_secret_key: string;
  google: {
    client_id: string;
  };
  auth: {
    session_secret: string;
  };
  chat: {
    client: string;
    base_url?: string;
    api_key?: string;
    web_search_api_key?: string;
    model: string;
    timeout_ms: number;
  };
  jwt: {
    key: string;
    secret: string;
    expires_in: string;
  };
}

export interface MongoDb {
  url: string;
}

function readPort(): number {
  const raw = process.env.APP_PORT ?? process.env.PORT ?? '3000';
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 3000;
}

export const Configs = (): Config => {
  const readPositiveInteger = (value: string | undefined, fallback: number) => {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };

  const chatClient = (process.env.CHAT_CLIENT || 'nvidia').toLowerCase();

  return {
    env: process.env.APP_ENVIROMENT || 'dev',
    context: process.env.CONTEXT || 'ott-platform',
    port: readPort(),
    databases: {
      mongo_db: {
        url:
          process.env.DATABASE_MONGO_URL || 'mongodb://localhost:27017/ott-db',
      },
    },
    jwt: {
      key: process.env.JWT_KEY || "b163e1a7-4b11-4a29-9a67-41279f250d07",
      secret: process.env.JWT_SECRET || "66f14b95-ee50-4f55-bd13-d073f802ccbe",
      expires_in: process.env.EXPIRY_IN || "1d",
    },
    admin_secret_key:
      process.env.ADMIN_SECRET_KEY || 'e3fd2ac5-c939-491b-aecf-0666908c071c',
    google: {
      client_id: process.env.GOOGLE_CLIENT_ID || '',
    },
    auth: {
      session_secret: process.env.AUTH_SESSION_SECRET || '',
    },
    chat: {
      client: chatClient,
      base_url: process.env.CHAT_BASE_URL,
      api_key:
        process.env.CHAT_API_KEY ||
        (chatClient === 'nvidia' ? process.env.NVIDIA_API_KEY : undefined),
      web_search_api_key: process.env.TAVILY_API_KEY,
      model:
        process.env.CHAT_MODEL ||
        (chatClient === 'nvidia'
          ? 'mistralai/mistral-large-4-1t-a52b'
          : 'qwen3:8b'),
      timeout_ms: readPositiveInteger(process.env.CHAT_TIMEOUT_MS, 240_000),
    },
  };
};

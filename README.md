<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Chat model configuration

The summarize endpoint uses `ChatClientService.prompt()` and selects its API from
environment configuration. Set `CHAT_CLIENT` to `ollama` (default), `openai`,
`anthropic`/`claude`, `deepseek`, `openrouter`, or `nvidia`. The OpenAI,
DeepSeek, OpenRouter, and NVIDIA clients use the OpenAI-compatible chat
completions format. Anthropic uses its Messages API, and Ollama uses `/api/chat`.

```bash
CHAT_CLIENT=openai
CHAT_MODEL=gpt-4o-mini
CHAT_API_KEY=your-api-key
# Optional: override the provider's API base URL
CHAT_BASE_URL=https://api.openai.com/v1
# Optional: request timeout in milliseconds (default 60000)
CHAT_TIMEOUT_MS=60000
```

For Ollama, `CHAT_BASE_URL` defaults to `http://127.0.0.1:11434`, and
`CHAT_MODEL` defaults to `qwen3:8b`. `CHAT_API_KEY` is used as a bearer token
for OpenAI-compatible providers and as `x-api-key` for Anthropic.

For NVIDIA vision, set `CHAT_CLIENT=nvidia` and `NVIDIA_API_KEY`. The default
model is `minimaxai/minimax-m3.1-flash`; set `CHAT_MODEL` to select another
NVIDIA model. This model uses the NVIDIA API's 16,384-token output limit,
temperature `1`, top-p `0.95`, and seed `0`, and supports streamed responses.
The `/chat` endpoint accepts one `images` item as a PNG/JPEG/WebP base64 data
URL alongside the text prompt. `findImageDataUrl(1)` in
`src/chat-client/image-input.ts` reads a local `image_1.png`, `.jpg`, `.jpeg`, or
`.webp` file and converts it to the required data URL.

```ts
import axios from 'axios';
import { findImageDataUrl } from './src/chat-client/image-input.js';

const image = await findImageDataUrl(1);
const { data } = await axios.post('http://localhost:3000/chat', {
  prompt: 'Describe the color and shape on the left and on the right.',
  images: [image],
});
console.log(data);
```

The chat client can execute model-requested tools for arithmetic, web search,
currency conversion, current UTC time, and common unit conversions. Web search
uses Tavily and requires `TAVILY_API_KEY`; currency conversion uses the public
Frankfurter reference-rate API. The other tools run locally in the application.

## MongoDB chat history

The app connects to MongoDB using `DATABASE_MONGO_URL` (default:
`mongodb://localhost:27017/ott-db`). Each model request is stored in the
`chat_logs` collection with its request and response, provider/model, status,
duration, provider call payloads, tool arguments/results, and token usage. Token
usage is summed across tool-call rounds while each provider response retains its
raw usage fields. Set or reuse `conversationId` on chat requests to group turns;
the response includes the generated ID when one was not supplied.
The schema defines indexes for request ID, conversation/time, provider/time,
and status/time. Automatic index creation is disabled when `APP_ENVIROMENT=prod`,
so production deployments should provision those indexes during deployment.

The chat API exposes `POST /chat` for tool-enabled responses and `POST
/chat/stream` for streamed text responses. Authenticated Google users can list
their own recent threads with `GET /chat/conversations` and load one with
`GET /chat/conversations/:conversationId`. Pass the returned `conversationId`
on later prompts to continue with the last 20 successful text turns as model
context.

## Google sign-in

Set `GOOGLE_CLIENT_ID` in the backend, `AUTH_SESSION_SECRET` to a random secret
of at least 32 characters, and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` in the Next.js
app to the same Google OAuth web client ID. Add the frontend origin
(during local development, `http://localhost:3001`) to the client's authorized
JavaScript origins in Google Cloud. The browser uses Google Identity Services;
the API verifies each ID token's signature, issuer, audience, expiry, and
verified email. Chat and summary routes require Google sign-in, and conversation
logs are scoped to the verified Google subject. After Google sign-in, the app
uses a 14-day HttpOnly session cookie, so refreshes keep the user signed in.

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ npm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

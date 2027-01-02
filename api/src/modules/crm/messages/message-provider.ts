import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageChannel } from '@prisma/client';
import { EnvironmentVariables } from '../../../config/env.validation';

export type OutgoingMessage = {
  /** Same for every try of one message, for providers that drop repeats. */
  id: string;
  channel: MessageChannel;
  /** Country code and number, digits only: 905321112233. */
  phone: string;
  body: string;
};

/**
 * One SMS or WhatsApp company. To add one: write a class, add it to PROVIDERS
 * and set MESSAGE_SMS_PROVIDER or MESSAGE_WHATSAPP_PROVIDER to its name. Its
 * keys come from the environment of the API only.
 */
export interface MessageProvider {
  readonly name: string;
  send(message: OutgoingMessage): Promise<{ messageId: string | null }>;
}

/** The provider surely did not take the message. */
export class MessageRejected extends Error {
  constructor(
    message: string,
    /** Worth another try later, e.g. the provider was busy. */
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Sends nothing; for trying the screens. */
class MockProvider implements MessageProvider {
  readonly name = 'mock';

  send(message: OutgoingMessage) {
    return Promise.resolve({ messageId: `mock-${message.id}` });
  }
}

const PROVIDERS: Record<string, () => MessageProvider> = {
  mock: () => new MockProvider(),
};

@Injectable()
export class MessageProviders {
  private readonly active: Partial<Record<MessageChannel, MessageProvider>> =
    {};

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    for (const [channel, name] of [
      ['SMS', config.get('MESSAGE_SMS_PROVIDER', { infer: true })],
      ['WHATSAPP', config.get('MESSAGE_WHATSAPP_PROVIDER', { infer: true })],
    ] as const) {
      // A pretended "sent" must never be seen in the real shop.
      const allowed =
        name !== 'mock' ||
        config.get('NODE_ENV', { infer: true }) !== 'production';
      if (name && allowed) this.active[channel] = PROVIDERS[name]?.();
    }
  }

  get(channel: MessageChannel): MessageProvider | undefined {
    return this.active[channel];
  }
}

import { Injectable } from '@nestjs/common';
import { LlmGateway } from './llm/llm-gateway.service';

@Injectable()
export class ModelClient {
  constructor(private readonly gateway: LlmGateway) { }

  async json<T>(system: string, input: unknown, maxTokens = 2400): Promise<T> {
    return this.gateway.json<T>({
      stage: 'legacy_pipeline',
      system,
      input,
      maxTokens,
      lane: 'interactive',
    });
  }

  async jsonImage<T>(system: string, input: unknown, mimeType: string, image: Buffer, maxTokens = 1800): Promise<T> {
    return this.gateway.jsonImage<T>({
      stage: 'vision_ocr',
      system,
      input,
      mimeType,
      image,
      maxTokens,
      lane: 'interactive',
    });
  }
}

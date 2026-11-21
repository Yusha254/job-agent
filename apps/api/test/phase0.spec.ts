import { RedactionService } from '../src/redaction/redaction.service';
import { generateCV } from '../src/spikes/pdf-spike';

describe('Phase 0 Acceptance Tests', () => {
  describe('Redaction Layer', () => {
    const redaction = new RedactionService();

    it('should redact applicant name, email, phone number, and national ID', () => {
      const applicantName = 'Joshua Kyalo';
      const input = `Hello, my name is Joshua Kyalo. You can reach me at joshua.kyalo@example.com or +254 712 345678. My ID: 12345678.`;

      const result = redaction.redact(input, applicantName);

      expect(result.redactionRan).toBe(true);
      expect(result.redactedText).not.toContain('Joshua Kyalo');
      expect(result.redactedText).not.toContain('joshua.kyalo@example.com');
      expect(result.redactedText).not.toContain('+254 712 345678');
      expect(result.redactedText).not.toContain('12345678');

      // Verify restore brings back exact original values
      const restored = redaction.restore(result.redactedText, result.mapping);
      expect(restored).toBe(input);
    });

    it('should recursively redact objects and arrays', () => {
      const data = {
        candidate: 'Joshua Kyalo',
        contacts: ['test@domain.com', 'call +254700112233'],
        details: {
          note: 'Reach out to Joshua on WhatsApp',
        },
      };

      const result = redaction.redactObject(data, 'Joshua Kyalo');
      expect(result.redactionRan).toBe(true);
      expect(result.redacted.candidate).not.toContain('Joshua');
      expect(result.redacted.contacts[0]).not.toContain('test@domain.com');
    });
  });

  describe('PDF Spike Memory Benchmark', () => {
    it('should render a one-page CV and remain under 300 MB peak memory', async () => {
      const sampleCV = {
        name: 'Joshua Kyalo',
        contact: {
          location: 'Nairobi, Kenya',
          email: 'joshua@example.com',
          phone: '+254 700 000000',
          github: 'github.com/joshua',
        },
        summary: 'Full-stack software engineer with extensive NestJS and Next.js experience.',
        skills: {
          Languages: ['TypeScript', 'JavaScript', 'Python'],
          Frameworks: ['NestJS', 'Next.js', 'React'],
        },
        experience: [
          {
            role: 'Software Engineer',
            company: 'Tech Corp',
            period: '2023 - Present',
            highlights: ['Designed resilient queue architectures', 'Implemented LLM gateway rate limiting'],
          },
        ],
        education: [
          {
            degree: 'B.Sc. Computer Science',
            institution: 'University of Nairobi',
            year: '2023',
          },
        ],
      };

      const { buffer, peakMemoryMb } = await generateCV(sampleCV);
      expect(buffer.length).toBeGreaterThan(1000);
      expect(peakMemoryMb).toBeLessThan(300);
    });
  });
});

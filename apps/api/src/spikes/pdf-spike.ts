const PDFDocument = require('pdfkit');
import { createWriteStream } from 'node:fs';
import { resolve } from 'node:path';

export interface CVData {
  name: string;
  contact: {
    location: string;
    email: string;
    phone: string;
    github: string;
  };
  summary: string;
  skills: Record<string, string[]>;
  experience: Array<{
    role: string;
    company: string;
    period: string;
    highlights: string[];
  }>;
  education: Array<{
    degree: string;
    institution: string;
    year: string;
  }>;
}

export function generateCV(data: CVData, outputPath?: string): Promise<{ buffer: Buffer; peakMemoryMb: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const startMemory = process.memoryUsage().rss / (1024 * 1024);
    let peakMemory = startMemory;

    const trackMemory = () => {
      const current = process.memoryUsage().rss / (1024 * 1024);
      if (current > peakMemory) peakMemory = current;
    };

    const doc = new PDFDocument({
      size: 'A4',
      margin: 36, // 0.5 inch margins for 1-page fit
      info: {
        Title: `${data.name} - CV`,
        Author: data.name,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      trackMemory();
    });

    doc.on('end', () => {
      trackMemory();
      const buffer = Buffer.concat(chunks);
      resolvePromise({ buffer, peakMemoryMb: Math.round(peakMemory) });
    });

    doc.on('error', rejectPromise);

    if (outputPath) {
      doc.pipe(createWriteStream(outputPath));
    }

    // --- RENDER CONTENT (Clean ATS Layout) ---
    // Header
    doc.fontSize(18).font('Helvetica-Bold').text(data.name, { align: 'center' });
    doc.moveDown(0.2);

    const contactLine = [
      data.contact.location,
      data.contact.email,
      data.contact.phone,
      data.contact.github,
    ].filter(Boolean).join('  |  ');
    doc.fontSize(9).font('Helvetica').text(contactLine, { align: 'center' });
    doc.moveDown(0.6);

    // Divider function
    const sectionHeader = (title: string) => {
      doc.fontSize(11).font('Helvetica-Bold').text(title.toUpperCase());
      doc.moveTo(doc.page.margins.left, doc.y)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y)
        .lineWidth(0.5)
        .strokeColor('#333333')
        .stroke();
      doc.moveDown(0.3);
    };

    // Summary
    sectionHeader('Professional Summary');
    doc.fontSize(9).font('Helvetica').text(data.summary, { lineGap: 1.5 });
    doc.moveDown(0.5);

    // Skills
    sectionHeader('Technical Skills');
    for (const [category, skillsList] of Object.entries(data.skills)) {
      doc.fontSize(9).font('Helvetica-Bold').text(`${category}: `, { continued: true });
      doc.font('Helvetica').text(skillsList.join(', '));
    }
    doc.moveDown(0.5);

    // Experience
    sectionHeader('Experience');
    for (const exp of data.experience) {
      doc.fontSize(10).font('Helvetica-Bold').text(exp.role, { continued: true });
      doc.font('Helvetica').text(`  —  ${exp.company}`, { continued: true });
      doc.font('Helvetica-Oblique').text(` (${exp.period})`, { align: 'right' });

      for (const bullet of exp.highlights) {
        doc.fontSize(8.5).font('Helvetica').text(`•  ${bullet}`, {
          indent: 8,
          lineGap: 1,
        });
      }
      doc.moveDown(0.3);
    }

    // Education
    sectionHeader('Education');
    for (const edu of data.education) {
      doc.fontSize(9.5).font('Helvetica-Bold').text(edu.degree, { continued: true });
      doc.font('Helvetica').text(`  —  ${edu.institution}`, { continued: true });
      doc.font('Helvetica-Oblique').text(` (${edu.year})`, { align: 'right' });
    }

    doc.end();
  });
}

// Run if called directly
if (require.main === module) {
  const sampleCV: CVData = {
    name: 'Joshua Kyalo',
    contact: {
      location: 'Nairobi, Kenya',
      email: 'joshua@example.com',
      phone: '+254 700 000000',
      github: 'github.com/joshua',
    },
    summary: 'Full-stack software engineer with strong TypeScript, NestJS, and Next.js experience building resilient API pipelines, event-driven architectures, and high-performance developer tooling.',
    skills: {
      'Languages & Frameworks': ['TypeScript', 'JavaScript', 'Node.js', 'NestJS', 'Next.js', 'React', 'Python'],
      'Databases & Queues': ['PostgreSQL', 'Prisma ORM', 'Redis', 'BullMQ'],
      'Tools & DevOps': ['Docker', 'Git', 'Linux', 'REST APIs', 'KaTeX', 'TailwindCSS'],
    },
    experience: [
      {
        role: 'Full-Stack Engineer',
        company: 'Fieldnote Software',
        period: '2023 - Present',
        highlights: [
          'Architected an automated multi-stage application pipeline processing job postings with sub-second hard-filter validation.',
          'Built rate-limited LLM gateway ensuring strict adherence to provider token limits and zero prompt data leaks.',
          'Integrated BullMQ queues backed by Redis with automated Postgres reconciliation recovering 100% of non-terminal jobs.',
        ],
      },
      {
        role: 'Software Developer',
        company: 'Tech Solutions Ltd',
        period: '2022 - 2023',
        highlights: [
          'Engineered responsive web interfaces using Next.js, React, and TypeScript serving 10,000+ monthly active users.',
          'Designed relational database schemas and optimized indexing strategy in PostgreSQL, reducing query latency by 45%.',
        ],
      },
    ],
    education: [
      {
        degree: 'B.Sc. in Computer Science',
        institution: 'University of Nairobi',
        year: '2019 - 2023',
      },
    ],
  };

  generateCV(sampleCV)
    .then(({ buffer, peakMemoryMb }) => {
      console.log(`[PDF Spike] Generated 1-page CV: ${buffer.length} bytes`);
      console.log(`[PDF Spike] Peak Memory: ${peakMemoryMb} MB (Threshold: < 300 MB)`);
      if (peakMemoryMb < 300) {
        console.log('[PDF Spike] PASS: Memory is well within 300 MB limit.');
      } else {
        console.error('[PDF Spike] FAIL: Memory exceeded 300 MB.');
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('[PDF Spike] Error:', err);
      process.exit(1);
    });
}

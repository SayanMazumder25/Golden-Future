import { parseResumeWithGemini, toHumanAiError } from '../services/geminiService.js';

export async function parseResume(req, res) {
  try {
    const pastedText = typeof req.body?.resumeText === 'string' ? req.body.resumeText : '';
    const file = req.file;

    if (!file && !pastedText.trim()) {
      res.status(400).json({
        error: 'Please select a PDF, Word (.docx), or TXT resume file, or paste your resume text.',
      });
      return;
    }

    const parsed = await parseResumeWithGemini({
      text: pastedText,
      fileBuffer: file?.buffer,
      mimeType: file?.mimetype,
      fileName: file?.originalname,
    });

    res.json({
      profile: parsed,
      fileName: file?.originalname ?? 'Pasted Resume',
    });
  } catch (error) {
    res.status(500).json({ error: toHumanAiError(error) });
  }
}

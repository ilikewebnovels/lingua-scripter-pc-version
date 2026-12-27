/**
 * Settings API Routes
 */
import express from 'express';
import { readData, writeData, SETTINGS_FILE } from './utils.js';

const router = express.Router();

// Default settings configuration
export const defaultSettings = {
    provider: 'gemini',
    apiKey: '',
    deepseekApiKey: '',
    openRouterApiKey: '',
    openaiApiKey: '',
    openaiEndpoint: '',
    openRouterModelProviders: '',
    model: 'gemini-2.5-flash',
    isGlossaryModelEnabled: false,
    autoGlossary: false,
    glossaryProvider: 'gemini',
    glossaryModel: 'gemini-2.5-flash',
    glossaryApiKey: '',
    glossaryDeepseekApiKey: '',
    glossaryOpenRouterApiKey: '',
    glossaryOpenaiApiKey: '',
    glossaryOpenaiEndpoint: '',
    glossaryOpenRouterModelProviders: '',
    theme: 'blue',
    fontFamily: 'font-sans',
    fontSize: 1,
    fontColor: '',
    temperature: 0.5,
    sourceLanguage: 'Auto-detect',
    targetLanguage: 'English',
    systemInstruction: 'You are an expert translator specializing in webnovels. First, detect the language of the provided text, then translate it into fluent, natural {{targetLanguage}}. Your primary goal is to preserve the original tone and narrative style. When a glossary is provided, you MUST adhere to it strictly for the specified terms. You may also be provided with Character Information for context (including their original and translated names); use this to ensure consistent character details (like names and pronouns) in your translation.',
    isStreamingEnabled: true,
    isTranslationMemoryEnabled: true,
    isAutoCharacterDetectionEnabled: true,
    isConnectButtonEnabled: true,
    reasoningEffort: 'auto',
    batchSkipTranslated: true,
    batchSize: 10
};

// Get settings
router.get('/', async (_, res) => {
    const settings = await readData(SETTINGS_FILE, defaultSettings);
    res.json({ ...defaultSettings, ...settings });
});

// Save settings
router.post('/', async (req, res) => {
    await writeData(SETTINGS_FILE, {...req.body,syncTime:Date.now()});
    res.json(req.body);
});

export default router;

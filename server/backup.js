import express from 'express';
import { sql } from './database.js';
const router = express.Router();
router.post('/restore-full-backup', async (req,res,next) => {
    const { projects, chapters, glossaries, characterDBs } = req.body;
    if (!Array.isArray(projects) || !Array.isArray(chapters)) return res.sendStatus(400);
    try {
        await sql('restore', { value: req.body });
        res.json({ success:true, message:'Full backup restored successfully', stats: {
            projects:projects.length, chapters:chapters.length,
            glossaries:Object.keys(glossaries || {}).length, characterDBs:Object.keys(characterDBs || {}).length,
        } });
    } catch (error) { next(error); }
});
export default router;

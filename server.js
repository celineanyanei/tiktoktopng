const express = require('express');
const cors = require('cors');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const crypto = require('crypto');
const archiver = require('archiver');
const uuidv4 = crypto.randomUUID.bind(crypto);

const app = express();
const PORT = process.env.PORT || 7860;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/outputs', express.static(path.join(__dirname, 'outputs')));

// Ensure directories exist
const downloadsDir = path.join(__dirname, 'downloads');
const outputsDir = path.join(__dirname, 'outputs');

if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });
if (!fs.existsSync(outputsDir)) fs.mkdirSync(outputsDir, { recursive: true });

// Auto-cleanup function
function scheduleCleanup(targetPath, isDir = false, delayMs = 10 * 60 * 1000) {
    setTimeout(() => {
        try {
            if (fs.existsSync(targetPath)) {
                if (isDir) {
                    fs.rmSync(targetPath, { recursive: true, force: true });
                } else {
                    fs.unlinkSync(targetPath);
                }
                console.log(`Cleaned up: ${targetPath}`);
            }
        } catch (err) {
            console.error(`Error cleaning up ${targetPath}:`, err.message);
        }
    }, delayMs);
}

// Fetch TikTok video info using tikwm API
async function getTikTokVideoUrl(tiktokUrl) {
    try {
        const response = await axios.post('https://www.tikwm.com/api/', { url: tiktokUrl }, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
        
        if (response.data && response.data.code === 0 && response.data.data) {
            return response.data.data.play; // Watermark-free url
        } else {
            throw new Error(response.data?.msg || "Failed to fetch video from tikwm");
        }
    } catch (error) {
        console.error("TikTok Fetch Error:", error.message);
        throw new Error("Unable to fetch the TikTok video. Please check the URL.");
    }
}

// Download video using axios
async function downloadVideo(videoUrl, outputPath) {
    const writer = fs.createWriteStream(outputPath);
    const response = await axios({
        url: videoUrl,
        method: 'GET',
        responseType: 'stream'
    });

    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
        writer.on('finish', resolve);
        writer.on('error', reject);
    });
}

// Extract frames using ffmpeg
function extractFrames(videoPath, outputFolder, startTime, endTime, fps) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(outputFolder)) fs.mkdirSync(outputFolder, { recursive: true });

        let command = ffmpeg(videoPath);
        
        if (startTime !== undefined && startTime !== '') {
            command = command.setStartTime(startTime);
        }
        
        if (endTime !== undefined && endTime !== '') {
            command = command.setDuration(endTime - (startTime || 0));
        }

        command
            .outputOptions([
                `-vf fps=${fps}`,
                '-q:v 2' // high quality
            ])
            .output(path.join(outputFolder, 'frame_%04d.png'))
            .on('end', () => {
                // Read generated files
                fs.readdir(outputFolder, (err, files) => {
                    if (err) return reject(err);
                    const images = files.filter(f => f.endsWith('.png')).sort();
                    resolve(images);
                });
            })
            .on('error', (err) => {
                reject(err);
            })
            .run();
    });
}

// Create ZIP file
function createZip(sourceDir, outPath) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(outPath);
        const archive = archiver('zip', { zlib: { level: 9 } });

        output.on('close', resolve);
        archive.on('error', reject);

        archive.pipe(output);
        archive.directory(sourceDir, false);
        archive.finalize();
    });
}

app.post('/api/convert', async (req, res) => {
    const { url, startTime, endTime, fps, zipOnly } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'TikTok URL is required' });
    }

    const sessionId = uuidv4();
    const videoPath = path.join(downloadsDir, `${sessionId}.mp4`);
    const sessionOutputFolder = path.join(outputsDir, sessionId);

    try {
        console.log(`[${sessionId}] Starting process for: ${url}`);
        
        // 1. Get video URL
        const directUrl = await getTikTokVideoUrl(url);
        
        // 2. Download video
        console.log(`[${sessionId}] Downloading video...`);
        await downloadVideo(directUrl, videoPath);
        
        // 3. Extract frames
        console.log(`[${sessionId}] Extracting frames (FPS: ${fps})...`);
        const frameFps = parseFloat(fps) || 5;
        const sTime = parseFloat(startTime) || 0;
        let eTime = parseFloat(endTime) || undefined;
        
        const images = await extractFrames(videoPath, sessionOutputFolder, sTime, eTime, frameFps);
        
        // Delete video immediately after extraction
        if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
        
        if (zipOnly) {
            console.log(`[${sessionId}] Creating ZIP...`);
            const zipFileName = `frames_${sessionId}.zip`;
            const zipPath = path.join(outputsDir, zipFileName);
            
            await createZip(sessionOutputFolder, zipPath);
            
            // Cleanup raw frames folder immediately since we have zip
            fs.rmSync(sessionOutputFolder, { recursive: true, force: true });
            
            // Schedule fallback cleanup for zip
            scheduleCleanup(zipPath, false);
            
            res.json({ success: true, type: 'zip', url: `/api/download-zip/${sessionId}` });
        } else {
            console.log(`[${sessionId}] Sending ${images.length} images...`);
            
            const imageUrls = images.map(img => `/outputs/${sessionId}/${img}`);
            
            // Schedule fallback cleanup for output folder
            scheduleCleanup(sessionOutputFolder, true);
            
            res.json({ success: true, type: 'images', urls: imageUrls, sessionId: sessionId });
        }

    } catch (error) {
        console.error(`[${sessionId}] Error:`, error.message);
        
        // Attempt cleanup on error
        if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
        if (fs.existsSync(sessionOutputFolder)) fs.rmSync(sessionOutputFolder, { recursive: true, force: true });
        
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/download-zip/:sessionId', (req, res) => {
    const sessionId = req.params.sessionId;
    const zipPath = path.join(outputsDir, `frames_${sessionId}.zip`);
    
    if (fs.existsSync(zipPath)) {
        res.download(zipPath, `tiktok_frames.zip`, (err) => {
            // Auto destroy zip after 1 time use
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
        });
    } else {
        res.status(404).send('File already downloaded and destroyed.');
    }
});

app.post('/api/cleanup', (req, res) => {
    const { sessionId } = req.body;
    if (sessionId) {
        const folder = path.join(outputsDir, sessionId);
        if (fs.existsSync(folder)) fs.rmSync(folder, { recursive: true, force: true });
    }
    res.json({ success: true });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running on http://0.0.0.0:${PORT}`);
});

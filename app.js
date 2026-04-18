// app.js

// Config
const TARGET_OBJECTS = ['person', 'cell phone', 'bottle', 'laptop', 'book', 'cup'];
const CONFIDENCE_THRESHOLD = 0.6;
const DEBOUNCE_TIME_MS = 1000; // Time object needs to be continuously present to trigger
const REMOVE_TIME_MS = 2000; // Time after which object is considered gone

// State
let model = null;
let video = document.getElementById('webcam');
let canvas = document.getElementById('detection-canvas');
let ctx = canvas.getContext('2d');
let isDetecting = true;
let showBoxes = true;
let lastFrameTime = 0;

// UI Elements
const webcamIndicator = document.getElementById('webcam-indicator');
const webcamStatus = document.getElementById('webcam-status');
const modelIndicator = document.getElementById('model-indicator');
const modelStatus = document.getElementById('model-status');
const detectedList = document.getElementById('detected-list');
const fpsCounter = document.getElementById('fps-counter');
const historyList = document.getElementById('history-list');
const loadingOverlay = document.getElementById('loading-overlay');
const togglePauseBtn = document.getElementById('toggle-pause');
const toggleBoxesBtn = document.getElementById('toggle-boxes');

// Colors for boxes
const colorMap = {
    'person': '#00ff88',
    'cell phone': '#ff5500',
    'bottle': '#00ddff',
    'laptop': '#00ffee',
    'book': '#b700ff',
    'cup': '#ffea00'
};

// Object tracker for debounce
const objectTracker = {};
TARGET_OBJECTS.forEach(obj => {
    objectTracker[obj] = {
        firstSeen: 0,
        lastSeen: 0,
        active: false,
        cardElement: document.getElementById(`card-${obj}`)
    };
});

async function setupWebcam() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: 640, height: 480 },
            audio: false
        });
        video.srcObject = stream;
        
        return new Promise((resolve) => {
            video.onloadedmetadata = () => {
                video.play();
                // Ensure canvas matches video resolution
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                webcamIndicator.classList.add('active');
                webcamStatus.innerText = 'Active';
                resolve();
            };
        });
    } catch (e) {
        webcamIndicator.classList.add('error');
        webcamStatus.innerText = 'Error / Denied';
        console.error('Webcam error:', e);
    }
}

async function loadModel() {
    modelIndicator.classList.add('loading');
    model = await cocoSsd.load();
    modelIndicator.classList.remove('loading');
    modelIndicator.classList.add('active');
    modelStatus.innerText = 'Loaded';
    loadingOverlay.classList.add('hidden');
}

function updateFPS(now) {
    if (lastFrameTime) {
        const fps = Math.round(1000 / (now - lastFrameTime));
        fpsCounter.innerText = fps;
    }
    lastFrameTime = now;
}

function drawBoundingBox(prediction, isTop3) {
    if (!showBoxes) return;
    
    const [x, y, width, height] = prediction.bbox;
    const color = colorMap[prediction.class] || '#ffffff';
    
    // Video is mirrored via CSS. Canvas is not. Mirror coordinates.
    const mirroredX = canvas.width - x - width;
    
    // Draw box
    ctx.strokeStyle = color;
    ctx.lineWidth = isTop3 ? 4 : 2;
    ctx.shadowColor = color;
    ctx.shadowBlur = isTop3 ? 15 : 5;
    ctx.strokeRect(mirroredX, y, width, height);
    
    // Draw background for text
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    const text = `${prediction.class} (${Math.round(prediction.score * 100)}%)`;
    ctx.font = '600 16px Inter';
    const textWidth = ctx.measureText(text).width;
    ctx.fillRect(mirroredX, y - 25, textWidth + 10, 25);
    
    // Draw text
    ctx.fillStyle = '#05050a';
    ctx.fillText(text, mirroredX + 5, y - 8);
}

function updateTracker(predictions, now) {
    predictions.forEach(p => {
        if (p.score > CONFIDENCE_THRESHOLD && TARGET_OBJECTS.includes(p.class)) {
            const tracker = objectTracker[p.class];
            tracker.lastSeen = now;
            
            if (tracker.firstSeen === 0) {
                tracker.firstSeen = now;
            } else if (!tracker.active && (now - tracker.firstSeen > DEBOUNCE_TIME_MS)) {
                tracker.active = true;
                tracker.cardElement.classList.remove('hidden');
                tracker.cardElement.style.position = 'relative'; 
                addToHistory(p.class, p.score);
            }
        }
    });
    
    // Deactivate objects not seen for a while
    TARGET_OBJECTS.forEach(obj => {
        const tracker = objectTracker[obj];
        if (tracker.active && (now - tracker.lastSeen > REMOVE_TIME_MS)) {
            tracker.active = false;
            tracker.firstSeen = 0;
            tracker.cardElement.classList.add('hidden');
            setTimeout(() => {
                if (!tracker.active) tracker.cardElement.style.position = 'absolute';
            }, 400); // Wait for transition
        } else if (!tracker.active && tracker.firstSeen !== 0 && (now - tracker.lastSeen > REMOVE_TIME_MS)) {
            tracker.firstSeen = 0; // reset partial detections
        }
    });
}

function addToHistory(objName, score) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${objName}</span> <span class="conf">${Math.round(score * 100)}%</span>`;
    historyList.prepend(li);
    if (historyList.children.length > 10) {
        historyList.lastChild.remove();
    }
}

async function detectionLoop(now) {
    if (!isDetecting) {
        requestAnimationFrame(detectionLoop);
        return;
    }
    
    updateFPS(now);
    
    if (video.readyState >= 2 && model) {
        const predictions = await model.detect(video);
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Sort by confidence to get top 3
        const sorted = [...predictions].sort((a, b) => b.score - a.score);
        const top3 = sorted.slice(0, 3);
        
        const detectedNames = new Set();
        
        sorted.forEach(p => {
            if (p.score > CONFIDENCE_THRESHOLD) {
                const isTop3 = top3.includes(p);
                drawBoundingBox(p, isTop3);
                detectedNames.add(p.class);
            }
        });
        
        detectedList.innerText = Array.from(detectedNames).join(', ') || 'None';
        updateTracker(predictions, now);
    }
    
    requestAnimationFrame(detectionLoop);
}

// Background Particles
function initParticles() {
    const pCanvas = document.getElementById('particles-canvas');
    const pCtx = pCanvas.getContext('2d');
    
    pCanvas.width = window.innerWidth;
    pCanvas.height = window.innerHeight;
    
    const particles = [];
    for(let i=0; i<50; i++) {
        particles.push({
            x: Math.random() * pCanvas.width,
            y: Math.random() * pCanvas.height,
            vx: (Math.random() - 0.5) * 0.5,
            vy: (Math.random() - 0.5) * 0.5,
            size: Math.random() * 2 + 1
        });
    }
    
    function drawParticles() {
        pCtx.clearRect(0, 0, pCanvas.width, pCanvas.height);
        pCtx.fillStyle = 'rgba(0, 255, 238, 0.3)';
        
        particles.forEach(p => {
            p.x += p.vx;
            p.y += p.vy;
            
            if (p.x < 0) p.x = pCanvas.width;
            if (p.x > pCanvas.width) p.x = 0;
            if (p.y < 0) p.y = pCanvas.height;
            if (p.y > pCanvas.height) p.y = 0;
            
            pCtx.beginPath();
            pCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            pCtx.fill();
        });
        
        requestAnimationFrame(drawParticles);
    }
    
    drawParticles();
    
    window.addEventListener('resize', () => {
        pCanvas.width = window.innerWidth;
        pCanvas.height = window.innerHeight;
    });
}

// Event Listeners
togglePauseBtn.addEventListener('click', () => {
    isDetecting = !isDetecting;
    togglePauseBtn.innerText = isDetecting ? 'Pause Detection' : 'Resume Detection';
    togglePauseBtn.classList.toggle('active');
    if (!isDetecting) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        detectedList.innerText = 'Paused';
    }
});

toggleBoxesBtn.addEventListener('click', () => {
    showBoxes = !showBoxes;
    toggleBoxesBtn.innerText = showBoxes ? 'Hide Boxes' : 'Show Boxes';
    toggleBoxesBtn.classList.toggle('active');
    if (!showBoxes) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
});

// Initialize
async function init() {
    initParticles();
    await setupWebcam();
    await loadModel();
    requestAnimationFrame(detectionLoop);
}

init();

// DOM Elements
const videoElement = document.querySelector('.input_video');
const canvasElement = document.querySelector('.output_canvas');
const canvasCtx = canvasElement.getContext('2d');
const startBtn = document.getElementById('start-btn');
const stopBtn = document.getElementById('stop-btn');
const statusText = document.getElementById('status-text');
const translatedTextEl = document.getElementById('translated-text');
const logList = document.getElementById('log-list');

// Translation State
let isTranslating = false;
let lastTranslationTime = 0;
const TRANSLATION_COOLDOWN = 3000; // ms between speech triggers

// Helper: Log message
function logMsg(msg) {
    console.log(msg);
    const li = document.createElement('li');
    const time = new Date().toLocaleTimeString();
    li.textContent = `[${time}] ${msg}`;
    logList.prepend(li);
}

// ---------------------------------------------------------
// 1. Digital Twin Avatar (Three.js Setup)
// ---------------------------------------------------------
const avatarContainer = document.getElementById('avatar-container');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, avatarContainer.clientWidth / 300, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });

renderer.setSize(avatarContainer.clientWidth, 300);
avatarContainer.appendChild(renderer.domElement);

// Add lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
dirLight.position.set(0, 5, 5);
scene.add(dirLight);

// Create a simple "Head" and "Mouth" for the Digital Twin
const headGeometry = new THREE.SphereGeometry(1.5, 32, 32);
const headMaterial = new THREE.MeshPhongMaterial({ color: 0xffccaa });
const head = new THREE.Mesh(headGeometry, headMaterial);
scene.add(head);

// Eyes
const eyeGeometry = new THREE.SphereGeometry(0.2, 16, 16);
const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0x111111 });
const leftEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
leftEye.position.set(-0.6, 0.5, 1.3);
head.add(leftEye);
const rightEye = new THREE.Mesh(eyeGeometry, eyeMaterial);
rightEye.position.set(0.6, 0.5, 1.3);
head.add(rightEye);

// Mouth (We will animate this based on speaking and expressions)
const mouthGeometry = new THREE.BoxGeometry(1, 0.1, 0.2);
const mouthMaterial = new THREE.MeshBasicMaterial({ color: 0x882222 });
const mouth = new THREE.Mesh(mouthGeometry, mouthMaterial);
mouth.position.set(0, -0.5, 1.4);
head.add(mouth);

camera.position.z = 5;

let isSpeaking = false;
let mouthScaleState = 0;
let currentExpression = "Neutral";

// Animation Loop for Avatar
function animateAvatar() {
    requestAnimationFrame(animateAvatar);
    
    // Slight idle bobbing
    head.rotation.y = Math.sin(Date.now() * 0.001) * 0.1;
    head.position.y = Math.sin(Date.now() * 0.002) * 0.05;

    // Apply facial expression to Avatar
    if (currentExpression === "Happy" || currentExpression === "Laughing") {
        mouth.scale.set(1.5, mouth.scale.y, 1);
        mouth.position.y = -0.4;
    } else if (currentExpression === "Sad" || currentExpression === "Crying") {
        mouth.scale.set(0.8, mouth.scale.y, 1);
        mouth.position.y = -0.6;
    } else if (currentExpression === "Angry") {
        mouth.scale.set(0.6, mouth.scale.y, 1);
        mouth.position.y = -0.5;
    } else if (currentExpression === "Sleepy" || currentExpression === "Tired") {
        mouth.scale.set(1, 0.5, 1);
        leftEye.scale.set(1, 0.3, 1);
        rightEye.scale.set(1, 0.3, 1);
    } else {
        mouth.scale.set(1, mouth.scale.y, 1);
        mouth.position.y = -0.5;
        leftEye.scale.set(1, 1, 1);
        rightEye.scale.set(1, 1, 1);
    }

    // Mouth animation for speaking
    if (isSpeaking || currentExpression === "Laughing") {
        mouthScaleState += 0.2;
        mouth.scale.y = 1 + Math.abs(Math.sin(mouthScaleState)) * 5; // Animate mouth opening
    } else if (currentExpression !== "Sleepy" && currentExpression !== "Tired") {
        mouth.scale.y = 1; // Closed mouth
    }
    
    renderer.render(scene, camera);
}
animateAvatar();

// Resize handling
window.addEventListener('resize', () => {
    if(avatarContainer.clientWidth > 0) {
        camera.aspect = avatarContainer.clientWidth / 300;
        camera.updateProjectionMatrix();
        renderer.setSize(avatarContainer.clientWidth, 300);
    }
});

// ---------------------------------------------------------
// 2. Text-To-Speech Output
// ---------------------------------------------------------
function speakTranslation(text) {
    if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.onstart = () => { isSpeaking = true; };
        utterance.onend = () => { isSpeaking = false; mouthScaleState = 0; };
        window.speechSynthesis.speak(utterance);
        logMsg(`Spoke: "${text}"`);
    } else {
        logMsg("Text-to-Speech not supported in this browser.");
    }
}

// ---------------------------------------------------------
// 3. MediaPipe Sign/Gesture Recognition (Input)
// ---------------------------------------------------------
function getDistance(p1, p2) {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
}

function analyzeFaceLandmarks(landmarks) {
    // Face Mesh Landmarks reference (simplified):
    // 13: Upper lip center, 14: Lower lip center
    // 61: Left mouth corner, 291: Right mouth corner
    // 159, 145: Left eye upper/lower. 386, 374: Right eye upper/lower
    // 105: Left upper brow. 334: Right upper brow
    
    const mouthOpen = getDistance(landmarks[13], landmarks[14]);
    const mouthWidth = getDistance(landmarks[61], landmarks[291]);
    const leftEyeOpen = getDistance(landmarks[159], landmarks[145]);
    const rightEyeOpen = getDistance(landmarks[386], landmarks[374]);
    const avgEyeOpen = (leftEyeOpen + rightEyeOpen) / 2.0;

    // Distances relative to face size (approximate using distance from nose tip 1 to forehead 10)
    const faceSize = getDistance(landmarks[1], landmarks[10]);
    
    const normMouthOpen = mouthOpen / faceSize;
    const normMouthWidth = mouthWidth / faceSize;
    const normEyeOpen = avgEyeOpen / faceSize;

    // Heuristics for expressions
    if (normEyeOpen < 0.05) {
        return "Sleepy";
    }
    if (normEyeOpen < 0.08 && normMouthOpen < 0.02) {
        return "Tired";
    }
    if (normMouthWidth > 0.45 && normMouthOpen > 0.1) {
        return "Laughing";
    }
    if (normMouthWidth > 0.4) {
        return "Happy";
    }
    if (normMouthOpen > 0.2 && normEyeOpen < 0.1) {
        return "Crying"; // Wide mouth opening, squinty eyes
    }
    // Very rough heuristic for sad (mouth corners lower than center)
    const mouthCenterY = (landmarks[13].y + landmarks[14].y) / 2;
    if (landmarks[61].y > mouthCenterY + 0.02 && landmarks[291].y > mouthCenterY + 0.02) {
        return "Sad";
    }
    // Angry: Inner brows down (e.g. 107, 336 close to eyes)
    const leftBrowToEye = getDistance(landmarks[107], landmarks[159]);
    const normBrow = leftBrowToEye / faceSize;
    if (normBrow < 0.1) {
        return "Angry";
    }

    return "Neutral";
}

function analyzeHandLandmarks(landmarks) {
    // Determine if fingers are open
    const isThumbOpen = landmarks[4].x < landmarks[3].x; // Assuming right hand facing camera
    const isIndexOpen = landmarks[8].y < landmarks[6].y;
    const isMiddleOpen = landmarks[12].y < landmarks[10].y;
    const isRingOpen = landmarks[16].y < landmarks[14].y;
    const isPinkyOpen = landmarks[20].y < landmarks[18].y;

    const wristY = landmarks[0].y;
    const thumbTipY = landmarks[4].y;
    const thumbBaseY = landmarks[2].y;
    const indexTipY = landmarks[8].y;
    const middleTipY = landmarks[12].y;

    let text = "";
    
    // Raise Hand
    if (wristY < 0.3 && isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen) {
        return "Raise Hand";
    }

    // Thumb Up
    if (!isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && thumbTipY < thumbBaseY - 0.05) {
        return "Thumb Up";
    }
    // Thumb Down
    if (!isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && thumbTipY > thumbBaseY + 0.05) {
        return "Thumb Down";
    }

    // Okay (Thumb and Index tips touching, others open)
    const thumbIndexDist = getDistance(landmarks[4], landmarks[8]);
    if (thumbIndexDist < 0.05 && isMiddleOpen && isRingOpen && isPinkyOpen) {
        return "Okay";
    }

    // Love/Heart (Index and thumb crossing or heart shape - using simple V with index/middle and crossed for now, or standard ASL ILY)
    // ILY: Thumb open, Index Open, Pinky Open, Middle/Ring closed
    if (isThumbOpen && isIndexOpen && !isMiddleOpen && !isRingOpen && isPinkyOpen) {
        return "Heart (I Love You)";
    }

    // Yes (ASL 'Y': Thumb and Pinky extended)
    if (isThumbOpen && !isIndexOpen && !isMiddleOpen && !isRingOpen && isPinkyOpen) {
        return "Yes";
    }

    // No (ASL 'No': Index, Middle, Thumb touching together, others down)
    const thumbMiddleDist = getDistance(landmarks[4], landmarks[12]);
    if (thumbIndexDist < 0.1 && thumbMiddleDist < 0.1 && !isRingOpen && !isPinkyOpen) {
        return "No";
    }

    // Sorry (Fist over chest placeholder - fist with high Y but not too high)
    if (!isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && wristY > 0.5) {
        // We'll call a simple fist in lower frame "Sorry" or letter "A"/"S"
        // Let's refine letter A
        if (landmarks[4].y < landmarks[6].y) { // Thumb is by the side
            return "Alphabet: A (or Sorry)";
        }
    }

    // Alphabet: B (Flat hand, thumb tucked)
    if (isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen && !isThumbOpen) {
        return "Alphabet: B";
    }

    // Alphabet: C (Curved hand, thumb and index form a C, others slightly curved)
    if (thumbIndexDist > 0.08 && thumbIndexDist < 0.2 && !isMiddleOpen && !isRingOpen && !isPinkyOpen) {
        // Can be confused with others, keeping it loose
        return "Alphabet: C";
    }

    // Numbers
    if (isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && !isThumbOpen) {
        return "Number: 1"; // Or Alphabet D depending on thumb position
    }
    if (isIndexOpen && isMiddleOpen && !isRingOpen && !isPinkyOpen && !isThumbOpen) {
        const indexMiddleSpread = getDistance(landmarks[8], landmarks[12]);
        if (indexMiddleSpread > 0.05) {
            return "Victory / Peace";
        }
        return "Number: 2"; 
    }
    if (isThumbOpen && isIndexOpen && isMiddleOpen && !isRingOpen && !isPinkyOpen) {
        return "Number: 3";
    }
    if (!isThumbOpen && isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen) {
        return "Number: 4";
    }
    
    // Hello / Hi / Number 5 (All open)
    if (isThumbOpen && isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen) {
        // Vulcan Salute: Index/Middle together, Ring/Pinky together, gap between Middle and Ring
        const middleRingDist = getDistance(landmarks[12], landmarks[16]);
        const indexMiddleDist = getDistance(landmarks[8], landmarks[12]);
        const ringPinkyDist = getDistance(landmarks[16], landmarks[20]);
        if (middleRingDist > indexMiddleDist + 0.02 && middleRingDist > ringPinkyDist + 0.02) {
            return "Vulcan Salute";
        }
        
        if (wristY < 0.5) {
            return "Hello / Hi";
        } else {
            return "Number: 5";
        }
    }
    
    // Thank you (Flat hand near chin/mouth area, moving down - heuristics placeholder: open hand high Y)
    // We captured Raise Hand (y < 0.3). If it's between 0.3 and 0.5:
    if (isIndexOpen && isMiddleOpen && isRingOpen && isPinkyOpen && wristY > 0.3 && wristY < 0.5) {
        return "Thank You";
    }

    // Rock On
    if (!isMiddleOpen && !isRingOpen && isIndexOpen && isPinkyOpen && !isThumbOpen) {
        return "Rock On";
    }

    // Pointing Up
    if (isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && indexTipY < wristY - 0.1) {
        return "Pointing Up";
    }

    // Pointing Down
    if (isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && indexTipY > wristY + 0.1) {
        return "Pointing Down";
    }

    // Pointing Hand (Forward/side)
    if (isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && Math.abs(landmarks[8].x - landmarks[0].x) > 0.1 && Math.abs(indexTipY - wristY) < 0.1) {
        return "Pointing Hand";
    }

    // Fingers Pinching
    if (!isMiddleOpen && !isRingOpen && !isPinkyOpen) {
        const thumbIndexPinchDist = getDistance(landmarks[4], landmarks[8]);
        if (thumbIndexPinchDist < 0.03) {
            return "Fingers Pinching";
        }
    }

    // Crossed Fingers
    if (isIndexOpen && isMiddleOpen && !isRingOpen && !isPinkyOpen) {
        if (landmarks[12].x < landmarks[8].x) { // Right hand crossed
            return "Crossed Fingers";
        }
    }

    // Fight (Fist)
    if (!isIndexOpen && !isMiddleOpen && !isRingOpen && !isPinkyOpen && !isThumbOpen) {
        return "Fight (Fist)";
    }

    // Call Me (Thumb and pinky extended)
    if (isThumbOpen && isPinkyOpen && !isIndexOpen && !isMiddleOpen && !isRingOpen) {
        return "Call Me";
    }

    return text;
}

let lastHandTranslation = "";
let lastFaceTranslation = "";

function analyzeMultiHandGestures(multiHandLandmarks) {
    if (multiHandLandmarks.length === 2) {
        const hand1 = multiHandLandmarks[0];
        const hand2 = multiHandLandmarks[1];
        
        const wristDist = getDistance(hand1[0], hand2[0]);
        const indexTipDist = getDistance(hand1[8], hand2[8]);
        const pinkyTipDist = getDistance(hand1[20], hand2[20]);
        
        // Namaste / Praying Hands
        if (wristDist < 0.1 && indexTipDist < 0.08 && pinkyTipDist < 0.08) {
            const h1IndexOpen = hand1[8].y < hand1[6].y;
            const h2IndexOpen = hand2[8].y < hand2[6].y;
            if (h1IndexOpen && h2IndexOpen && hand1[0].y > hand1[8].y) {
                return "Namaste / Praying Hands";
            }
        }
        
        // Clapping
        if (wristDist < 0.15 && indexTipDist > 0.08 && indexTipDist < 0.2) {
            return "Clapping"; 
        }
    }
    return "";
}

function onResultsHands(results) {
    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    
    // Draw Camera output
    canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        // Draw landmarks
        for (const landmarks of results.multiHandLandmarks) {
            drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, {color: '#00FF00', lineWidth: 2});
            drawLandmarks(canvasCtx, landmarks, {color: '#FF0000', lineWidth: 1, radius: 2});
        }

        // Analyze gesture
        if (isTranslating) {
            let translation = "";
            if (results.multiHandLandmarks.length === 2) {
                translation = analyzeMultiHandGestures(results.multiHandLandmarks);
            }
            
            if (!translation) {
                translation = analyzeHandLandmarks(results.multiHandLandmarks[0]);
            }

            if (translation && translation !== lastHandTranslation) {
                lastHandTranslation = translation;
                updateDashboard();
            }
        }
    } else {
        lastHandTranslation = "";
    }
    canvasCtx.restore();
}

function onResultsFace(results) {
    if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
        for (const landmarks of results.multiFaceLandmarks) {
            if (isTranslating) {
                const expression = analyzeFaceLandmarks(landmarks);
                if (expression !== lastFaceTranslation) {
                    lastFaceTranslation = expression;
                    currentExpression = expression;
                    updateDashboard();
                }
            }
        }
    } else {
        lastFaceTranslation = "";
        currentExpression = "Neutral";
    }
}

function updateDashboard() {
    const now = Date.now();
    let combinedText = "";
    if (lastHandTranslation) combinedText += `Gesture: ${lastHandTranslation}. `;
    if (lastFaceTranslation) combinedText += `Expression: ${lastFaceTranslation}.`;
    
    translatedTextEl.textContent = combinedText || "Waiting...";
    
    if (combinedText && (now - lastTranslationTime > TRANSLATION_COOLDOWN)) {
        speakTranslation(combinedText);
        lastTranslationTime = now;
    }
}

// Initialize MediaPipe Hands
const hands = new Hands({
    locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
    }
});
hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
});
hands.onResults(onResultsHands);

// Initialize MediaPipe Face Mesh
const faceMesh = new FaceMesh({
    locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`;
    }
});
faceMesh.setOptions({
    maxNumFaces: 1,
    refineLandmarks: true,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
});
faceMesh.onResults(onResultsFace);

const cameraObj = new Camera(videoElement, {
    onFrame: async () => {
        await hands.send({image: videoElement});
        await faceMesh.send({image: videoElement});
    },
    width: 640,
    height: 480
});

// ---------------------------------------------------------
// 4. App Controls
// ---------------------------------------------------------
startBtn.addEventListener('click', () => {
    isTranslating = true;
    cameraObj.start();
    statusText.textContent = "Status: Camera Active. Translating gestues & expressions...";
    logMsg("System started.");
    startBtn.style.opacity = 0.5;
    stopBtn.style.opacity = 1;
});

stopBtn.addEventListener('click', () => {
    isTranslating = false;
    cameraObj.stop();
    statusText.textContent = "Status: Stopped.";
    logMsg("System stopped.");
    startBtn.style.opacity = 1;
    stopBtn.style.opacity = 0.5;
    
    // Clear canvas
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    translatedTextEl.textContent = "...";
    currentExpression = "Neutral";
});

logMsg("App initialized. Click start to begin.");

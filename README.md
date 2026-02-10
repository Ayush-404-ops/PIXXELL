# PIXXEL — Context-Aware AI Photo Editor

A full-stack AI photo editor that interprets natural language instructions to apply context-aware edits to images.

## Features

### Core Features
- **AI Zone Editor** — Highlight areas on an image with a brush, assign per-zone prompts, and let AI edit each zone (remove objects, recolor, generate content)
- **Object Fusion** — Generate and insert new objects into scenes with spatial and lighting consistency
- **Multi-Zone Processing** — Each zone gets its own mask + prompt → processed sequentially for clean results

### Custom Features
- **Sketch-to-Image** — Draw a rough shape on the canvas → AI generates a photorealistic object from the sketch
- **AI Background Generator** — Generate entirely new backgrounds from text prompts (8 presets + custom)
- **Voice Input** — Speak your prompts via microphone (Web Speech API)

### Editing Tools
- Crop, Resize, Adjust (brightness/contrast/saturation), Text overlay
- AI Background Removal (ImageKit), AI Image Extend, AI Retouch & Upscale

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15, React 19, Fabric.js 6, TailwindCSS 4, Radix UI |
| Auth | Clerk |
| Database | Convex |
| Image Hosting | ImageKit |
| AI Backend | ComfyUI + Stable Diffusion 1.5 + SAM 2 |
| AI Models | SD 1.5 Inpainting, ControlNet Scribble, SAM2 Hiera Base+ |

## Architecture

```
┌──────────────────┐     ┌──────────────────────────────┐
│   Next.js App    │────▶│   ComfyUI (GPU Server)       │
│   localhost:3000  │     │   port 8188                  │
│                  │     │                              │
│ • Fabric.js      │     │ • SD 1.5 Inpainting          │
│ • Zone Editor    │     │ • SAM 2 Segmentation         │
│ • Mask Extraction│     │ • ControlNet Scribble        │
│ • Prompt Cards   │     │ • Workflow Orchestration      │
└──────────────────┘     └──────────────────────────────┘
         │
         ▼
┌──────────────────┐
│   Convex Cloud   │
│   (Database)     │
└──────────────────┘
```

## Setup — Local Development

### Prerequisites
- Node.js 18+
- npm
- A Clerk account (auth)
- A Convex account (database)
- An ImageKit account (image hosting)
- A GPU server with CUDA support (for AI features)

### 1. Clone & Install

```bash
git clone <repo-url>
cd PIXXEL
npm install
```

### 2. Environment Variables

Create `.env.local` in the project root:

```env
# Clerk Auth
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<your-clerk-publishable-key>
CLERK_SECRET_KEY=<your-clerk-secret-key>
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up

# Convex
NEXT_PUBLIC_CONVEX_URL=<your-convex-deployment-url>

# ImageKit
NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY=<your-imagekit-public-key>
IMAGEKIT_PRIVATE_KEY=<your-imagekit-private-key>
NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT=<your-imagekit-url-endpoint>

# Unsplash (optional — for background image search)
NEXT_PUBLIC_UNSPLASH_ACCESS_KEY=<your-unsplash-key>

# ComfyUI Backend
NEXT_PUBLIC_COMFYUI_URL=http://localhost:8188
```

### 3. Start Convex Backend

```bash
npx convex dev
```

### 4. Start Development Server

```bash
npm run dev
```

Open http://localhost:3000

### 5. GPU Server Setup (ComfyUI)

See [`works/setup.md`](works/setup.md) for detailed step-by-step instructions.

**Quick summary:**

```bash
# On your GPU server:
conda create -n pixxel python=3.11 -y && conda activate pixxel
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121

git clone https://github.com/comfyanonymous/ComfyUI.git && cd ComfyUI
pip install -r requirements.txt

# Download models to ComfyUI/models/checkpoints/
# - sd-v1-5-inpainting.ckpt (SD 1.5 Inpainting)
# - v1-5-pruned-emaonly.safetensors (SD 1.5 Base)

# Install SAM2 custom node
cd custom_nodes && git clone https://github.com/neverbiasu/ComfyUI-SAM2.git
cd ComfyUI-SAM2 && pip install -r requirements.txt

# Start ComfyUI
python main.py --listen 0.0.0.0 --port 8188
```

If running on a remote server, use SSH port forwarding:
```bash
ssh -L 8188:localhost:8188 user@your-server-ip
```

## Verification

See [`works/checking.md`](works/checking.md) for a full verification checklist.

## VRAM Requirements

| Component | VRAM |
|---|---|
| SD 1.5 Inpainting (fp16) | ~4 GB |
| SAM 2 Base+ | ~2.5 GB |
| ControlNet Scribble | ~1.5 GB |
| ComfyUI Overhead | ~1 GB |
| **Total** | **~9-10 GB** |

Runs within the 20 GB VRAM constraint.

## Project Structure

```
PIXXEL/
├── app/
│   ├── api/
│   │   ├── comfyui/route.js          # ComfyUI API proxy
│   │   └── imagekit/upload/route.js   # Image upload
│   ├── (main)/
│   │   ├── dashboard/                 # Project dashboard
│   │   └── editor/[projectId]/        # Main editor
│   │       └── _components/
│   │           ├── _tools/
│   │           │   ├── zone-editor.jsx      # AI Zone Editor (core)
│   │           │   ├── sketch-to-image.jsx  # Sketch → Image
│   │           │   ├── bg-generator.jsx     # AI Background Gen
│   │           │   ├── adjust.jsx           # Manual adjustments
│   │           │   ├── crop.jsx             # Crop tool
│   │           │   └── ...
│   │           ├── canvas.jsx         # Fabric.js canvas
│   │           ├── editor-sidebar.jsx # Tool panels
│   │           └── editor-topbar.jsx  # Toolbar buttons
│   └── page.js                        # Landing page
├── convex/                            # Database schema & functions
├── context/                           # React context (canvas state)
├── hooks/                             # Custom hooks
├── components/                        # Shared UI components
├── works/
│   ├── ps.md                          # Problem statement
│   ├── details.md                     # Architecture analysis
│   ├── setup.md                       # GPU server setup guide
│   └── checking.md                    # Verification checklist
└── .env.local                         # Environment variables
```

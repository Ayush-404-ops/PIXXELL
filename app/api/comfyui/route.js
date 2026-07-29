import { NextResponse } from "next/server";

// ComfyUI server URL — configurable via env
const COMFYUI_URL = process.env.NEXT_PUBLIC_COMFYUI_URL || "http://localhost:8188";
console.log(`[ComfyUI API Route] Using COMFYUI_URL: ${COMFYUI_URL}`);

// Submit a workflow to ComfyUI
async function submitWorkflow(workflow) {
  const response = await fetch(`${COMFYUI_URL}/prompt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`ComfyUI error: ${response.status} — ${text}`);
  }

  return response.json();
}

// Poll for completion and get the result image
async function waitForResult(promptId, timeout = 120000) {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    const response = await fetch(`${COMFYUI_URL}/history/${promptId}`);
    const history = await response.json();

    if (history[promptId]) {
      const outputs = history[promptId].outputs;
      // Find the first output node with images
      for (const nodeId of Object.keys(outputs)) {
        if (outputs[nodeId].images && outputs[nodeId].images.length > 0) {
          const image = outputs[nodeId].images[0];
          return {
            filename: image.filename,
            subfolder: image.subfolder || "",
            type: image.type || "output",
          };
        }
      }
      throw new Error("No image output found in workflow results");
    }

    // Wait 1 second before polling again
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw new Error("Workflow timed out");
}

// Fetch the result image as base64
async function getResultImage(filename, subfolder, type) {
  const params = new URLSearchParams({ filename, subfolder, type });
  const response = await fetch(`${COMFYUI_URL}/view?${params}`);

  if (!response.ok) {
    throw new Error("Failed to fetch result image from ComfyUI");
  }

  const arrayBuffer = await response.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  const contentType = response.headers.get("content-type") || "image/png";

  return `data:${contentType};base64,${base64}`;
}

// Upload an image to ComfyUI's input folder
async function uploadImage(base64Data, filename) {
  // Strip the data URL prefix if present
  const base64Clean = base64Data.replace(/^data:image\/\w+;base64,/, "");
  const buffer = Buffer.from(base64Clean, "base64");
  console.log(`[ComfyUI Upload] ${filename}: buffer size = ${buffer.length} bytes`);

  const formData = new FormData();
  formData.append("image", new Blob([buffer], { type: "image/png" }), filename);
  formData.append("overwrite", "true");

  const response = await fetch(`${COMFYUI_URL}/upload/image`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`[ComfyUI Upload] FAILED: ${response.status} — ${errorText}`);
    throw new Error(`Failed to upload image to ComfyUI: ${errorText}`);
  }

  const result = await response.json();
  console.log(`[ComfyUI Upload] SUCCESS: saved as ${result.name} in ${result.subfolder || "input/"}`);
  return result;
}

function normalizePromptText(text = "") {
  return String(text).replace(/\s+/g, " ").trim();
}

function simplifyLocalizedPhrase(phrase) {
  let value = normalizePromptText(phrase);
  value = value.replace(/^(?:the|a|an)\s+/i, "");
  value = value.replace(/\b(?:kept|located|standing|sitting|placed|positioned)\b.*$/i, "");
  value = value.replace(/\b(?:on the left side of|on the right side of|to the left of|to the right of|next to|near|beside|behind|in front of|above|below|around)\b.*$/i, "");
  return normalizePromptText(value);
}

function extractEditSubject(prompt) {
  const text = normalizePromptText(prompt);
  const patterns = [
    /\bremove(?:\s+the)?\s+(.+?)(?:\s+from\b|$)/i,
    /\breplace(?:\s+the)?\s+(.+?)(?:\s+with\b|$)/i,
    /\bchange(?:\s+the)?\s+color of\s+(.+?)(?:\s+to\b|$)/i,
    /\bchange(?:\s+the)?\s+(.+?)(?:\s+to\b|$)/i,
    /\benlarge(?:\s+the)?\s+(.+?)(?:\s+(?:kept|on|in|at|with|to)\b|$)/i,
    /\bmake(?:\s+the)?\s+(.+?)(?:\s+to\b|$)/i,
    /\bturn(?:\s+the)?\s+(.+?)(?:\s+to\b|$)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const candidate = simplifyLocalizedPhrase(match[1]);
      if (candidate) return candidate;
    }
  }

  return "";
}

function extractInsertAnchor(prompt) {
  const text = normalizePromptText(prompt);
  const patterns = [
    /\b(?:next to|near|beside|to the left of|to the right of|on the left side of|on the right side of|in front of|behind|above|below|around)\s+(?:the\s+|a\s+|an\s+)?(.+?)(?:[,.]|$)/i,
    /\b(?:add|place|insert|put)\s+(?:a|an|the)?\s+.+?\s+(?:next to|near|beside|to the left of|to the right of|on the left side of|on the right side of|in front of|behind|above|below)\s+(?:the\s+|a\s+|an\s+)?(.+?)(?:[,.]|$)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const candidate = simplifyLocalizedPhrase(match[1]);
      if (candidate) return candidate;
    }
  }

  return "";
}

function buildLocalizedInpaintWorkflow(imageName, prompt, negativePrompt = "", editMode = "object_edit") {
  const isInsertMode = editMode === "object_insert";
  const segmentPrompt = isInsertMode ? extractInsertAnchor(prompt) : extractEditSubject(prompt);

  if (!segmentPrompt) {
    return null;
  }

  const tunedPrompt = isInsertMode
    ? `Add the requested object naturally into the scene near the detected anchor. Keep perspective, scale, lighting, shadows, and background consistent. ${prompt}`
    : `Edit only the targeted object or region while preserving the rest of the image, composition, background, lighting, and identity. ${prompt}`;
  const tunedNegativePrompt = isInsertMode
    ? `${negativePrompt || "blurry, low quality, distorted, artifacts"}, floating object, inconsistent lighting, wrong perspective, poor blend, duplicated object`
    : `${negativePrompt || "blurry, low quality, distorted, artifacts"}, change whole image, altered background, composition shift, extra objects`;

  return {
    "1": {
      class_type: "LoadImage",
      inputs: { image: imageName },
    },
    "2": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "v1-5-pruned-emaonly.safetensors" },
    },
    "3": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: tunedPrompt || "high quality, detailed, realistic",
        clip: ["2", 1],
      },
    },
    "4": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: tunedNegativePrompt,
        clip: ["2", 1],
      },
    },
    "5": {
      class_type: "SAM2ModelLoader",
      inputs: { model_name: "sam2_1_hiera_base_plus.pt" },
    },
    "6": {
      class_type: "GroundingDinoModelLoader",
      inputs: { model_name: "GroundingDINO_SwinT_OGC (694MB)" },
    },
    "7": {
      class_type: "GroundingDinoSAM2Segment",
      inputs: {
        sam_model: ["5", 0],
        grounding_dino_model: ["6", 0],
        image: ["1", 0],
        prompt: segmentPrompt,
        threshold: isInsertMode ? 0.25 : 0.3,
        keep_model_loaded: false,
      },
    },
    ...(isInsertMode
      ? {
          "7b": {
            class_type: "InvertMask",
            inputs: {
              mask: ["7", 1],
            },
          },
        }
      : {}),
    "8": {
      class_type: "VAEEncodeForInpaint",
      inputs: {
        pixels: ["1", 0],
        vae: ["2", 2],
        mask: isInsertMode ? ["7b", 0] : ["7", 1],
        grow_mask_by: isInsertMode ? 16 : 12,
      },
    },
    "9": {
      class_type: "KSampler",
      inputs: {
        model: ["2", 0],
        positive: ["3", 0],
        negative: ["4", 0],
        latent_image: ["8", 0],
        seed: Math.floor(Math.random() * 1000000000),
        steps: 35,
        cfg: isInsertMode ? 7.5 : 8.5,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: isInsertMode ? 0.7 : 0.55,
      },
    },
    "10": {
      class_type: "VAEDecode",
      inputs: {
        samples: ["9", 0],
        vae: ["2", 2],
      },
    },
    "11": {
      class_type: "SaveImage",
      inputs: {
        images: ["10", 0],
        filename_prefix: "pixxel_output",
      },
    },
  };
}

// Build inpainting workflow using VAEEncodeForInpaint (the proper way)
function buildInpaintWorkflow(imageName, maskName, prompt, negativePrompt = "") {
  return {
    "1": {
      class_type: "LoadImage",
      inputs: { image: imageName },
    },
    "2": {
      class_type: "LoadImage",
      inputs: { image: maskName },
    },
    // Convert RGB mask image to actual mask (reads red channel: white=1, black=0)
    "2b": {
      class_type: "ImageToMask",
      inputs: {
        image: ["2", 0],
        channel: "red",
      },
    },
    "3": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "v1-5-pruned-emaonly.safetensors" },
    },
    "4": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: prompt || "high quality, detailed, realistic",
        clip: ["3", 1],
      },
    },
    "5": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: negativePrompt || "blurry, duplicate, bad quality, distorted, artifacts, poorly rendered, watermark, text, low quality, out of focus, mutated",
        clip: ["3", 1],
      },
    },
    // VAEEncodeForInpaint handles mask properly — grows mask for blending
    "6": {
      class_type: "VAEEncodeForInpaint",
      inputs: {
        pixels: ["1", 0],
        vae: ["3", 2],
        mask: ["2b", 0],
        grow_mask_by: 12,
      },
    },
    "8": {
      class_type: "KSampler",
      inputs: {
        model: ["3", 0],
        positive: ["4", 0],
        negative: ["5", 0],
        latent_image: ["6", 0],
        seed: Math.floor(Math.random() * 1000000000),
        steps: 35,
        cfg: 8.0,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 0.55,
      },
    },
    "9": {
      class_type: "VAEDecode",
      inputs: {
        samples: ["8", 0],
        vae: ["3", 2],
      },
    },
    "10": {
      class_type: "SaveImage",
      inputs: {
        images: ["9", 0],
        filename_prefix: "pixxel_output",
      },
    },
  };
}

// Build image-to-image workflow for prompt-only edits with mode-specific guidance.
function buildImg2ImgWorkflow(imageName, prompt, negativePrompt = "", editMode = "object_edit") {
  const isInsertMode = editMode === "object_insert";
  const tunedPrompt = isInsertMode
    ? `Insert the requested object naturally into the scene. Maintain correct perspective, scale, orientation, lighting, shadows, and context. ${prompt}`
    : `Edit only the requested object or region while preserving the rest of the image, composition, background, lighting, and identity. ${prompt}`;
  const tunedNegativePrompt = isInsertMode
    ? `${negativePrompt || "blurry, low quality, distorted, artifacts"}, floating object, inconsistent lighting, wrong perspective, poor blend`
    : `${negativePrompt || "blurry, low quality, distorted, artifacts"}, change whole image, altered background, composition shift, extra objects`;
  const denoise = isInsertMode ? 0.65 : 0.50;
  const cfg = isInsertMode ? 8.0 : 8.5;

  return {
    "1": {
      class_type: "LoadImage",
      inputs: { image: imageName },
    },
    "2": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "v1-5-pruned-emaonly.safetensors" },
    },
    "3": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: tunedPrompt || "high quality, detailed, realistic",
        clip: ["2", 1],
      },
    },
    "4": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: tunedNegativePrompt,
        clip: ["2", 1],
      },
    },
    "5": {
      class_type: "VAEEncode",
      inputs: {
        pixels: ["1", 0],
        vae: ["2", 2],
      },
    },
    "6": {
      class_type: "KSampler",
      inputs: {
        model: ["2", 0],
        positive: ["3", 0],
        negative: ["4", 0],
        latent_image: ["5", 0],
        seed: Math.floor(Math.random() * 1000000000),
        steps: 35,
        cfg,
        sampler_name: "euler",
        scheduler: "normal",
        denoise,
      },
    },
    "7": {
      class_type: "VAEDecode",
      inputs: {
        samples: ["6", 0],
        vae: ["2", 2],
      },
    },
    "8": {
      class_type: "SaveImage",
      inputs: {
        images: ["7", 0],
        filename_prefix: "pixxel_output",
      },
    },
  };
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { action } = body;

    switch (action) {
      case "img2img": {
        const { image, prompt, negativePrompt, editMode } = body;

        if (!image) {
          return NextResponse.json(
            { error: "Image is required" },
            { status: 400 }
          );
        }

        const timestamp = Date.now();
        const imageResult = await uploadImage(image, `pixxel_input_${timestamp}.png`);

        const localizedWorkflow = buildLocalizedInpaintWorkflow(
          imageResult.name,
          prompt,
          negativePrompt,
          editMode
        );

        if (localizedWorkflow) {
          try {
            const { prompt_id } = await submitWorkflow(localizedWorkflow);
            const resultInfo = await waitForResult(prompt_id);
            const resultImage = await getResultImage(
              resultInfo.filename,
              resultInfo.subfolder,
              resultInfo.type
            );

            return NextResponse.json({
              success: true,
              image: resultImage,
              promptId: prompt_id,
            });
          } catch (localizedError) {
            console.warn("[ComfyUI] Localized edit failed, falling back to img2img:", localizedError);
          }
        }

        const workflow = buildImg2ImgWorkflow(
          imageResult.name,
          prompt,
          negativePrompt,
          editMode
        );

        const { prompt_id } = await submitWorkflow(workflow);
        const resultInfo = await waitForResult(prompt_id);
        const resultImage = await getResultImage(
          resultInfo.filename,
          resultInfo.subfolder,
          resultInfo.type
        );

        return NextResponse.json({
          success: true,
          image: resultImage,
          promptId: prompt_id,
        });
      }

      case "inpaint": {
        const { image, mask, prompt, negativePrompt } = body;

        if (!image || !mask) {
          return NextResponse.json(
            { error: "Image and mask are required" },
            { status: 400 }
          );
        }

        // Upload image and mask to ComfyUI
        const timestamp = Date.now();
        const [imageResult, maskResult] = await Promise.all([
          uploadImage(image, `pixxel_input_${timestamp}.png`),
          uploadImage(mask, `pixxel_mask_${timestamp}.png`),
        ]);

        // Build and submit workflow
        const workflow = buildInpaintWorkflow(
          imageResult.name,
          maskResult.name,
          prompt,
          negativePrompt
        );

        console.log(`[ComfyUI] Inpaint workflow:`, {
          prompt: prompt,
          steps: workflow["8"]?.inputs?.steps,
          denoise: workflow["8"]?.inputs?.denoise,
          cfg: workflow["8"]?.inputs?.cfg,
          growMaskBy: workflow["6"]?.inputs?.grow_mask_by,
        });

        const { prompt_id } = await submitWorkflow(workflow);

        // Wait for result
        const resultInfo = await waitForResult(prompt_id);

        // Fetch result as base64
        const resultImage = await getResultImage(
          resultInfo.filename,
          resultInfo.subfolder,
          resultInfo.type
        );

        return NextResponse.json({
          success: true,
          image: resultImage,
          promptId: prompt_id,
        });
      }

      case "process_zones": {
        const { image, zones, globalPrompt } = body;
        console.log("[ComfyUI] process_zones called, zones:", zones.length);

        if (!image || !zones || zones.length === 0) {
          return NextResponse.json(
            { error: "Image and at least one zone are required" },
            { status: 400 }
          );
        }

        let currentImage = image;

        // Process each zone sequentially
        for (let i = 0; i < zones.length; i++) {
          const zone = zones[i];
          console.log(`[ComfyUI] Processing zone ${i + 1}/${zones.length}, type: ${zone.type}, mode: ${zone.mode}`);
          // Resolve prompt based on mode
          let resolvedPrompt = "";
          switch (zone.mode) {
            case "custom":
              resolvedPrompt = zone.prompt || "";
              break;
            case "imagine":
              // For now, use a generic contextual prompt
              // In production, this would call a VLM
              resolvedPrompt =
                "fill this area naturally, matching the surrounding context, high quality, detailed";
              break;
            case "global_fallback":
              resolvedPrompt =
                globalPrompt ||
                "fill this area naturally, matching the surrounding context";
              break;
            default:
              resolvedPrompt = zone.prompt || globalPrompt || "";
          }

          if (zone.type === "remove") {
            resolvedPrompt =
              "empty space, clean background, natural scene continuation, seamless";
          }

          // Upload current image and zone mask
          const timestamp = Date.now();
          console.log(`[ComfyUI] Uploading image and mask...`);
          const [imageResult, maskResult] = await Promise.all([
            uploadImage(currentImage, `pixxel_zone_img_${timestamp}.png`),
            uploadImage(zone.mask, `pixxel_zone_mask_${timestamp}.png`),
          ]);
          console.log(`[ComfyUI] Uploaded: image=${imageResult.name}, mask=${maskResult.name}`);

          // Build and run inpainting workflow
          const workflow = buildInpaintWorkflow(
            imageResult.name,
            maskResult.name,
            resolvedPrompt
          );

          console.log(`[ComfyUI] Zone ${i + 1} workflow:`, {
            prompt: resolvedPrompt,
            imageFile: imageResult.name,
            maskFile: maskResult.name,
            workflowSteps: workflow["8"]?.inputs?.steps,
            workflowDenoise: workflow["8"]?.inputs?.denoise,
            workflowCFG: workflow["8"]?.inputs?.cfg,
          });

          console.log(`[ComfyUI] Submitting workflow...`);
          const { prompt_id } = await submitWorkflow(workflow);
          console.log(`[ComfyUI] Prompt ID: ${prompt_id}, waiting for result...`);
          const resultInfo = await waitForResult(prompt_id);
          console.log(`[ComfyUI] Result: ${resultInfo.filename}`);
          currentImage = await getResultImage(
            resultInfo.filename,
            resultInfo.subfolder,
            resultInfo.type
          );
          console.log(`[ComfyUI] Zone ${i + 1} done, result image length: ${currentImage.length}`);
        }

        // If global prompt exists as a style, do a final img2img pass
        // (optional — skip for now to keep it simple)

        return NextResponse.json({
          success: true,
          image: currentImage,
        });
      }

      case "health": {
        // Check if ComfyUI is reachable
        try {
          const response = await fetch(`${COMFYUI_URL}/system_stats`);
          const stats = await response.json();
          return NextResponse.json({ success: true, stats });
        } catch {
          return NextResponse.json(
            { success: false, error: "ComfyUI is not reachable" },
            { status: 503 }
          );
        }
      }

      default:
        return NextResponse.json(
          { error: `Unknown action: ${action}` },
          { status: 400 }
        );
    }
  } catch (error) {
    console.error("ComfyUI API error:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}

"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    ImageIcon,
    Wand2,
    Loader2,
    AlertTriangle,
    CheckCircle,
} from "lucide-react";
import { useCanvas } from "@/context/context";
import { FabricImage } from "fabric";

const BG_PRESETS = [
    { label: "Sunset Beach", prompt: "golden sunset on a tropical beach, warm lighting, palm trees" },
    { label: "Snowy Mountains", prompt: "snow-covered mountain peaks, blue sky, winter landscape" },
    { label: "City Skyline", prompt: "modern city skyline at night, neon lights, rain" },
    { label: "Forest Path", prompt: "enchanted forest path, sunlit, lush green trees, magical" },
    { label: "Studio White", prompt: "clean white studio background, soft even lighting" },
    { label: "Cyberpunk", prompt: "cyberpunk neon city, rain, purple and blue lights" },
    { label: "Underwater", prompt: "deep ocean underwater scene, coral reef, sunlight rays" },
    { label: "Space", prompt: "deep space nebula, stars, cosmic, galaxy background" },
];

export function BgGenerator({ project }) {
    const { canvasEditor, setProcessingMessage } = useCanvas();
    const [customPrompt, setCustomPrompt] = useState("");
    const [selectedPreset, setSelectedPreset] = useState(null);
    const [isProcessing, setIsProcessing] = useState(false);
    const [lastResult, setLastResult] = useState(false);

    const handleGenerate = async () => {
        const prompt = customPrompt || selectedPreset?.prompt;
        if (!prompt) {
            alert("Please enter a prompt or select a preset.");
            return;
        }

        setIsProcessing(true);
        setProcessingMessage("Generating new background with AI...");

        try {
            // Get current canvas image
            const allPaths = canvasEditor.getObjects().filter((obj) => obj.zoneId || obj.isSketchPath);
            allPaths.forEach((p) => (p.visible = false));

            const currentZoom = canvasEditor.getZoom();
            canvasEditor.setZoom(1);
            canvasEditor.setDimensions({ width: project.width, height: project.height });

            const canvasImage = canvasEditor.toDataURL({ format: "png", quality: 1 });

            canvasEditor.setZoom(currentZoom);
            canvasEditor.setDimensions({
                width: project.width * currentZoom,
                height: project.height * currentZoom,
            });
            allPaths.forEach((p) => (p.visible = true));
            canvasEditor.requestRenderAll();

            // Create a mask that covers everything EXCEPT the main subject
            // For now, we send the whole image with a "background" prompt
            // SAM foreground segmentation would happen on the backend
            const maskCanvas = document.createElement("canvas");
            maskCanvas.width = project.width;
            maskCanvas.height = project.height;
            const ctx = maskCanvas.getContext("2d");

            // Full white mask = inpaint everything (background)
            // The prompt guides what to generate
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

            // Leave center area black (approximate foreground — will be refined by SAM on backend)
            const centerX = project.width / 2;
            const centerY = project.height / 2;
            const subjectW = project.width * 0.4;
            const subjectH = project.height * 0.6;

            ctx.fillStyle = "#000000";
            ctx.beginPath();
            ctx.ellipse(centerX, centerY, subjectW / 2, subjectH / 2, 0, 0, Math.PI * 2);
            ctx.fill();

            const maskImage = maskCanvas.toDataURL("image/png");

            const response = await fetch("/api/comfyui", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "inpaint",
                    image: canvasImage,
                    mask: maskImage,
                    prompt: `${prompt}, beautiful background, high quality, 8k`,
                    negativePrompt: "blurry, low quality, distorted, text, watermark",
                }),
            });

            const result = await response.json();
            if (!result.success) throw new Error(result.error);

            // Load result
            const resultImage = await FabricImage.fromURL(result.image, {
                crossOrigin: "anonymous",
            });

            const mainImage = canvasEditor.getObjects().find((obj) => obj.type === "image");
            if (mainImage) {
                const props = {
                    left: mainImage.left,
                    top: mainImage.top,
                    scaleX: mainImage.scaleX,
                    scaleY: mainImage.scaleY,
                    originX: mainImage.originX,
                    originY: mainImage.originY,
                };
                canvasEditor.remove(mainImage);
                resultImage.set({ ...props, selectable: true, evented: true });
            }

            canvasEditor.add(resultImage);
            canvasEditor.setActiveObject(resultImage);
            canvasEditor.requestRenderAll();

            setLastResult(true);
            setCustomPrompt("");
            setSelectedPreset(null);
        } catch (error) {
            console.error("BG generation error:", error);
            alert(`Background generation failed: ${error.message}`);
        } finally {
            setIsProcessing(false);
            setProcessingMessage(null);
        }
    };

    if (!canvasEditor) {
        return <div className="p-4 text-white/70 text-sm">Canvas not ready</div>;
    }

    const mainImage = canvasEditor.getObjects().find((obj) => obj.type === "image");
    if (!mainImage) {
        return (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4">
                <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-amber-400 mt-0.5" />
                    <div>
                        <h3 className="text-amber-400 font-medium mb-1">No Image</h3>
                        <p className="text-amber-300/80 text-sm">Add an image first.</p>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {lastResult && (
                <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-3">
                    <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-400" />
                        <span className="text-green-400 text-sm">Background generated!</span>
                    </div>
                </div>
            )}

            {/* Presets */}
            <div>
                <h3 className="text-sm font-medium text-white mb-2">Quick Presets</h3>
                <div className="grid grid-cols-2 gap-2">
                    {BG_PRESETS.map((preset) => (
                        <button
                            key={preset.label}
                            onClick={() => {
                                setSelectedPreset(preset);
                                setCustomPrompt("");
                            }}
                            className={`text-xs p-2.5 rounded-lg border transition-all text-left ${selectedPreset?.label === preset.label
                                    ? "border-cyan-400 bg-cyan-500/10 text-cyan-300"
                                    : "border-white/10 bg-slate-700/30 text-white/70 hover:border-white/20"
                                }`}
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex items-center gap-2 text-white/30 text-xs">
                <div className="flex-1 h-px bg-white/10" />
                or
                <div className="flex-1 h-px bg-white/10" />
            </div>

            {/* Custom Prompt */}
            <div className="space-y-2">
                <label className="text-sm font-medium text-white">Custom Background</label>
                <Input
                    value={customPrompt}
                    onChange={(e) => {
                        setCustomPrompt(e.target.value);
                        setSelectedPreset(null);
                    }}
                    placeholder="Describe your ideal background..."
                    className="bg-slate-700/50 border-white/10 text-white text-sm"
                />
            </div>

            {/* Generate Button */}
            <Button
                onClick={handleGenerate}
                disabled={isProcessing || (!customPrompt && !selectedPreset)}
                className="w-full bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-medium py-5"
            >
                {isProcessing ? (
                    <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Generating...
                    </>
                ) : (
                    <>
                        <ImageIcon className="h-4 w-4 mr-2" /> Generate Background
                    </>
                )}
            </Button>

            <div className="bg-slate-700/20 rounded-lg p-3">
                <p className="text-xs text-white/50">
                    <strong className="text-white/70">How it works:</strong> AI segments
                    the foreground subject, then generates a new background from your
                    prompt while keeping the subject intact.
                </p>
            </div>
        </div>
    );
}

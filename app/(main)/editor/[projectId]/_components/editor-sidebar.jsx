"use client";

import React from "react";
import {
  Crop,
  Expand,
  Sliders,
  Palette,
  Maximize2,
  Text,
  Eye,
  Wand2,
  Pencil,
  ImageIcon,
} from "lucide-react";
import { AdjustControls } from "./_tools/adjust";
import { BackgroundControls } from "./_tools/background-controls";
import { useCanvas } from "@/context/context";
import { TextControls } from "./_tools/text";
import { AIExtenderControls } from "./_tools/ai-extend";
import { ResizeControls } from "./_tools/resize";
import { AIEdit } from "./_tools/ai-edit";
import { CropContent } from "./_tools/crop";
import { ZoneEditor } from "./_tools/zone-editor";
import { SketchToImage } from "./_tools/sketch-to-image";
import { BgGenerator } from "./_tools/bg-generator";

const TOOL_CONFIGS = {
  zone_editor: { title: "Zone Edit", icon: Wand2 },
  sketch_to_image: { title: "Prompt Edit", icon: Pencil },
  bg_generator: { title: "Backgrounds", icon: ImageIcon },
  resize: { title: "Resize", icon: Expand },
  crop: { title: "Crop", icon: Crop },
  adjust: { title: "Adjust", icon: Sliders },
  // background: { title: "Background", icon: Palette },
  // ai_extender: { title: "AI Extender", icon: Maximize2 },
  text: { title: "Text", icon: Text },
  // ai_edit: { title: "AI Enhance", icon: Eye },
};

export function EditorSidebar({ project }) {
  const { activeTool } = useCanvas();
  const toolConfig = TOOL_CONFIGS[activeTool];
  if (!toolConfig) return null;

  const Icon = toolConfig.icon;

  return (
    <div className="w-80 min-w-80 border-r border-white/10 flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
        <Icon className="h-4 w-4 text-cyan-400" />
        <h2 className="text-sm font-semibold text-white">{toolConfig.title}</h2>
      </div>

      {/* Content */}
      <div className="flex-1 p-3 overflow-y-auto">
        {renderToolContent(activeTool, project)}
      </div>
    </div>
  );
}

function renderToolContent(activeTool, project) {
  switch (activeTool) {
    case "crop":
      return <CropContent />;
    case "resize":
      return <ResizeControls project={project} />;
    case "adjust":
      return <AdjustControls />;
    // case "background":
    //   return <BackgroundControls project={project} />;
    // case "ai_extender":
    //   return <AIExtenderControls project={project} />;
    case "text":
      return <TextControls />;
    // case "ai_edit":
    //   return <AIEdit project={project} />;
    case "zone_editor":
      return <ZoneEditor project={project} />;
    case "sketch_to_image":
      return <SketchToImage project={project} />;
    case "bg_generator":
      return <BgGenerator project={project} />;
    default:
      return null;
  }
}

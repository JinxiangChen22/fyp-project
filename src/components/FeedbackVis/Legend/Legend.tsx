import React, { useState } from "react";
import { cn } from "@/lib/vis-utils";
import { useSharedConfigStore } from "@/lib/vis-store";
import ClusterLegend from "@/components/FeedbackVis/Legend/ClusterLegend";
import SequentialLegend from "@/components/FeedbackVis/Legend/SequentialLegend";

interface LegendProps {
  classes?: string;
  minR: number;
  maxR: number;
}

const Legend = (props: LegendProps) => {
  const { colorDimension } = useSharedConfigStore();
  const isSequential = colorDimension === "sentiment" || colorDimension === "coherence";

  const [isCollapsed, setIsCollapsed] = useState(true);

  return (
    <div
      className={cn(
        props.classes,
        "flex flex-col select-none bg-white/40 backdrop-blur-lg border border-base-200 rounded-lg p-2 px-3",
        isCollapsed ? "" : "pt-4 space-y-3",
      )}
    >
      <div
        className={cn(
          "transition-all duration-300 ease-in-out flex flex-col",
          isCollapsed ? "space-y-2" : "space-y-3",
        )}
      >
        {colorDimension !== "none" && (
          <>
            {isSequential ? (
              <SequentialLegend colorDimension={colorDimension} />
            ) : (
              <ClusterLegend colorDimension={colorDimension} />
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default Legend;

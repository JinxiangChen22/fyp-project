import React, { useRef, useEffect, useState, useMemo } from "react";
import {
  useFeedbackStore,
  useSharedConfigStore,
  useRevisionListStore,
} from "@/lib/vis-store";
import Menu from "@/components/FeedbackVis/Menu";
import PrepStation from "@/components/FeedbackVis/PrepStation";
import Legend from "@/components/FeedbackVis/Legend/Legend";
import { cn, getColor, normalizeAndTransform, eventTracker } from "@/lib/vis-utils";
import { cosineSimilarity } from "fast-cosine-similarity";
import * as d3 from "d3";
import {
  buildCohesionMatrix,
  getCohesionColor as getLexicalCohesionColor,
  CohesionMatrix
} from "@/lib/lexicalCohesion";
import { Segment } from "@/lib/types";

interface FeedbackVisProps {
  classes?: string;
  onBubbleSelect?: (id: number) => void;
}

const FeedbackVis = (props: FeedbackVisProps) => {
  const allFeedback = useFeedbackStore((state) => state.feedback);

  const [maxR, setMaxR] = useState(0);
  const [minR, setMinR] = useState(0);

  const {
    clusterDimension,
    numericalDimension,
    colorDimension,
    hoveredProvider,
    hoveredItem,
    hoveredSentence,
    setHoveredItem,
    searchedEmeddings,
    similarityThreshold,
    currentSelectedItems,
    currentRevisionItem,
    currentReferenceSentence,
  } = useSharedConfigStore();
  const revisionList = useRevisionListStore((state) => state.revisionList);
  const currentRevision = revisionList.find(
    (item) => item.id === currentRevisionItem,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);

  // Calculate cohesion matrix for clustering (must be outside useEffect)
  const cohesionMatrix = useMemo<CohesionMatrix | null>(() => {
    if (clusterDimension !== 'cohesion' && colorDimension !== 'coherence') return null;
    if (allFeedback.length === 0) return null;
    // Convert feedback items to segments for cohesion analysis
    const segments: Segment[] = allFeedback.map((item, i) => ({
      id: `segment-${i}`,
      label: item.type || 'discussion',
      text: item.content || '',
      start: 0,
      end: (item.content || '').length,
      reason: ''
    }));
    return buildCohesionMatrix(segments);
  }, [allFeedback, clusterDimension, colorDimension]);

  useEffect(() => {
    // Calculate the container dimensions
    const updateDimensions = () => {
      if (containerRef.current) {
        const { width, height } = containerRef.current.getBoundingClientRect();
        setDimensions({ width: width, height: height }); // Use full container
      }
    };

    // Initial dimensions calculation
    updateDimensions();

    // Recalculate dimensions on window resize
    window.addEventListener("resize", updateDimensions);
    return () => {
      window.removeEventListener("resize", updateDimensions);
    };
  }, []);

  useEffect(() => {
    if (!svgRef.current || !dimensions || allFeedback.length === 0) return;

    const { width, height } = dimensions;
    const svg = d3.select(svgRef.current);
    let hoverTimer: NodeJS.Timeout | null = null;

    type NodeType = d3.HierarchyCircularNode<{
      id: number;
      group: string;
      value: number;
      embeddings: number[];
      sentences: number[];
      source: string;
      color: string;
    }>;

    // Calculate cohesion group for each segment (connected = "Connected", isolated = "Isolated")
    const getCohesionGroup = (index: number): string => {
      if (!cohesionMatrix || index >= cohesionMatrix.segments.length) return "Others";
      const segmentId = cohesionMatrix.segments[index];
      return cohesionMatrix.isolated.includes(segmentId) ? "Isolated" : "Connected";
    };

    // Calculate nodes
    const calculateNodes = () => {
      // Use 'length' or 1 as default if numericalDimension is 'none'
      const values = allFeedback.map((item: any) => numericalDimension === "none" ? 1 : (item[numericalDimension] || 1));

      const transformedValues = normalizeAndTransform(values, (v) => v);

      const feedbackWithTransformedValues = allFeedback.map((item, index) => {
        // Determine group based on cluster dimension
        let group: string;
        if (clusterDimension === 'cohesion') {
          group = getCohesionGroup(index);
        } else {
          group = (item as any)[clusterDimension] || "Others";
        }

        // Calculate cohesion score for coloring if using cohesion color
        let cohesionScore = 0.5;
        if (colorDimension === 'coherence' && cohesionMatrix && index < cohesionMatrix.segments.length) {
          // Calculate average similarity for this segment
          const row = cohesionMatrix.matrix[index];
          const others = row.filter((_, i) => i !== index);
          const rawScore = others.length > 0 ? others.reduce((sum, val) => sum + val, 0) / others.length : 0;
          // Amplify score (10x) to match the amplification in lexicalCohesion.ts
          cohesionScore = Math.min(1, rawScore * 10);
        }

        return {
          ...item,
          transformedValues: transformedValues[index],
          group,
          cohesionScore
        };
      });

      const groupedFeedback = d3.group(
        feedbackWithTransformedValues,
        (item: any) => item.group,
      );

      const data = {
        children: Array.from(groupedFeedback, ([group, children]) => ({
          group,
          children: children.map((item) => ({
            id: item.id,
            group,
            value: item.transformedValues,
            color: colorDimension === 'coherence' ? item.cohesionScore : item[colorDimension],
            cohesionScore: item.cohesionScore,
            embeddings: item.embeddings,
            sentences: item.detection,
            source: item.source,
            content: item.content, // Pass content for panel display
          })),
        })),
      };

      const pack = d3.pack<any>().size([width, height]).padding(5);
      // Need a root node for hierarchy
      const root = d3.hierarchy(data).sum((d) => (d as any).value || 1);
      return pack(root).leaves();
    };

    // Create node groups
    const createNodeGroups = (
      enter: d3.Selection<d3.EnterElement, any, SVGSVGElement, unknown>,
    ) => {
      const group = enter.append<SVGGElement>("g");

      // Create filled circle
      const fillCircle = group
        .append<SVGCircleElement>("circle")
        .attr("class", "fill-circle")
        .attr("cx", (d: any) => d.x!)
        .attr("cy", (d: any) => d.y!)
        .attr("r", 0)
        .attr("fill", getFillColor)
        .attr("stroke", getStrokeColor as any)
        .attr("stroke-width", 3)
        .attr("opacity", getCircleOpacity);

      // Animate circle radius
      fillCircle
        .transition()
        .duration(300)
        .attr("r", (d: any) => d.r);

      // Attach event listeners
      fillCircle
        .on("click", handleClick)
        .on("mouseover", handleMouseOver)
        .on("mouseout", handleMouseOut);

      // Create bar-container circle
      group
        .append<SVGCircleElement>("circle")
        .attr("class", "bar-container-circle")
        .attr("cx", (d: any) => d.x!)
        .attr("cy", (d: any) => d.y!)
        .attr("r", (d: any) => Math.max(0, d.r - 6))
        .attr("fill", "none")
        .attr("stroke-dasharray", (d: any) => `0 ${2 * Math.PI * d.r}`)
        .attr("stroke-linecap", "round");

      // Create bar circle
      group
        .append<SVGCircleElement>("circle")
        .attr("class", "bar-circle")
        .attr("cx", (d: any) => d.x!)
        .attr("cy", (d: any) => d.y!)
        .attr("r", (d: any) => Math.max(0, d.r - 6))
        .attr("fill", "none")
        .attr("stroke-dasharray", (d: any) => `0 ${2 * Math.PI * d.r}`)
        .attr("stroke-linecap", "round");

      // Create progress circle
      group
        .append<SVGCircleElement>("circle")
        .attr("class", "progress-circle")
        .attr("cx", (d: any) => d.x!)
        .attr("cy", (d: any) => d.y!)
        .attr("r", (d: any) => d.r + 3)
        .attr("fill", "none")
        .attr("stroke", "transparent")
        .attr("stroke-width", 3)
        .attr("stroke-linecap", "round")
        .each(function (d: any) {
          const circumference = 2 * Math.PI * (d.r + 3);
          d3.select(this)
            .attr("stroke-dasharray", circumference)
            .attr("stroke-dashoffset", circumference);
        });

      return group;
    };

    // Handle click event
    const handleClick = (event: MouseEvent, d: any) => {
      // Trigger selection callback if provided
      if (props.onBubbleSelect) {
        props.onBubbleSelect(d.data.id);
      }
      
      // console.log("Clicked on feedback", d.data.id);

      if (event.shiftKey) {
        // console.log("Shift key pressed");
        event.preventDefault();

        const { similarityThreshold } = useSharedConfigStore.getState();
        const clickedEmbeddings = allFeedback.find(
          (item) => item.id === d.data.id,
        )?.embeddings as number[];

        if (!clickedEmbeddings) return;

        const matchedIds = allFeedback
          .filter((item) => {
            if (!item.embeddings) return false;
            const similarity = Math.abs(
              cosineSimilarity(clickedEmbeddings, item.embeddings),
            );
            return similarity > similarityThreshold;
          })
          .map((item) => item.id);

        const { currentSelectedItems, updateCurrentSelectedItems } =
          useSharedConfigStore.getState();
        const combinedIds = Array.from(
          new Set([...currentSelectedItems, ...matchedIds]),
        );
        updateCurrentSelectedItems(combinedIds);

        eventTracker({
          action: "add all similar feedback to prepstation",
          data: {
            feedbackID: d.data.id,
            similarIDs: matchedIds,
          },
        });
        return;
      }

      // console.log("Add feedback to selected feedback");
      const { currentSelectedItems, updateCurrentSelectedItems } =
        useSharedConfigStore.getState();

      if (currentSelectedItems.includes(d.data.id)) {
        eventTracker({
          action: "remove feedback from prepstation",
          data: {
            feedbackID: d.data.id,
          },
        });
      } else {
        eventTracker({
          action: "add feedback to prepstation",
          data: {
            feedbackID: d.data.id,
          },
        });
      }

      const newSelectedFeedbacks = currentSelectedItems.includes(d.data.id)
        ? currentSelectedItems.filter((id) => id !== d.data.id)
        : [...currentSelectedItems, d.data.id];

      updateCurrentSelectedItems(newSelectedFeedbacks);
      // console.log(newSelectedFeedbacks);
    };

    // Handle mouse over event
    const handleMouseOver = (event: MouseEvent, d: any) => {
      hoverTimer = setTimeout(() => {
        setHoveredItem(d.data.id);
        eventTracker({
          action: "hover on feedback bubble",
          data: {
            feedbackID: d.data.id,
          },
        });
      }, 500); // Reduced delay for better responsiveness
      const group = d3.select(
        (event.currentTarget as Element).parentNode as SVGGElement,
      );
      const progressCircle = group.select<SVGCircleElement>(".progress-circle");

      // Reset progress circle
      progressCircle
        .interrupt()
        .attr("stroke-dashoffset", (d: any) => 2 * Math.PI * (d.r + 3))
        .attr("stroke", "#00b5ff")
        .attr("stroke-opacity", 0);

      // Animate progress circle
      progressCircle
        .transition()
        .duration(1000) // Reduced duration
        .attr("stroke-opacity", 1)
        .attr("stroke-dashoffset", 0)
        .on("end", () => setHoveredItem(d.data.id));
    };

    // Handle mouse out event
    const handleMouseOut = (event: MouseEvent, d: any) => {
      hoverTimer && clearTimeout(hoverTimer);
      const group = d3.select(
        (event.currentTarget as Element).parentNode as SVGGElement,
      );
      const progressCircle = group
        .select<SVGCircleElement>(".progress-circle")
        .attr("r", (d: any) => d.r + 3);

      // Stop animation and reset progress circle
      progressCircle
        .interrupt()
        .attr("stroke", "transparent")
        .attr("stroke-dashoffset", (d: any) => 2 * Math.PI * (d.r + 3));

      setHoveredItem(null);
    };

    // Get stroke color based on selection state
    const getStrokeColor = (d: any) =>
      currentSelectedItems.includes(d.data.id) ? "#a1a1aa" : null;

    // Get circle opacity based on selection state
    const getCircleOpacity = (d: any) =>
      currentSelectedItems.includes(d.data.id) ? 1 : 0.8;

    // Get circle fill color based on categorical dimension
    const getFillColor = (d: any) => {
      if (currentSelectedItems.includes(d.data.id)) {
        return "#e5e6e6";
      }
      // Use cohesion color for coherence dimension
      if (colorDimension === 'coherence' && typeof d.data.cohesionScore === 'number') {
        return getLexicalCohesionColor(d.data.cohesionScore);
      }
      return getColor(colorDimension)(d.data.color as never);
    };

    // Setup simulation
    const setupSimulation = (nodes: any[]) => {
      const simulation = d3
        .forceSimulation(nodes)
        .force("x", d3.forceX(width / 2).strength(0.05))
        .force("y", d3.forceY(height / 2).strength(0.05))
        .force("cluster", forceCluster(nodes))
        .force("collide", forceCollide(nodes))
        .on("tick", () => {
          node.each(function (d) {
            const group = d3.select(this);

            // Keep within bounds (add padding for Menu at top and Legend at bottom)
            d.x = Math.max(d.r, Math.min(width - d.r, d.x!));
            d.y = Math.max(d.r + 40, Math.min(height - d.r - 80, d.y!));

            group
              .select<SVGCircleElement>(".fill-circle")
              .attr("cx", d.x!)
              .attr("cy", d.y!);

            group
              .select<SVGCircleElement>(".bar-circle")
              .attr("cx", d.x!)
              .attr("cy", d.y!);

            group
              .select<SVGCircleElement>(".bar-container-circle")
              .attr("cx", d.x!)
              .attr("cy", d.y!);

            group
              .select<SVGCircleElement>(".progress-circle")
              .attr("cx", d.x!)
              .attr("cy", d.y!);
          });
        });

      return simulation;
    };

    // Main logic flow
    const nodes = calculateNodes();
    setMinR(d3.min(nodes, (d: any) => d.r)!);
    setMaxR(d3.max(nodes, (d: any) => d.r)!);

    // Store bubble radii for future reference
    const radiiMap: Record<string, number> = {};
    nodes.forEach((node: any) => {
      radiiMap[node.data.id] = node.r;
    });
    useSharedConfigStore.getState().setBubbleRadii(radiiMap);

    const node = svg
      .selectAll<SVGGElement, any>("g")
      .data(nodes, (d: any) => d.data.id)
      .join(
        (enter) => createNodeGroups(enter),
        (update) =>
          update.each(function (d) {
            const group = d3.select(this);
            group
              .select(".fill-circle")
              .transition()
              .duration(300)
              .attr("fill", getFillColor)
              .attr("stroke", getStrokeColor as any)
              .attr("stroke-width", 3)
              .attr("r", d.r);
          }),
        (exit) =>
          exit.call((exit) =>
            exit
              .selectAll("circle")
              .transition()
              .duration(300)
              .attr("r", 0)
              .remove(),
          ),
      );

    // Apply drag behavior only to fill circles
    const simulation = setupSimulation(nodes);

    node
      .selectAll<
        SVGCircleElement,
        any
      >(".fill-circle")
      .call(
        d3
          .drag<SVGCircleElement, any>() 
          .on("start", (event, d: any) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on("drag", (event, d: any) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on("end", (event, d: any) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          }),
      );


    // Cleanup
    return () => {
      simulation.stop();
    };
  }, [
    dimensions,
    allFeedback,
    clusterDimension,
    numericalDimension,
    colorDimension,
    allFeedback.length,
    cohesionMatrix,
  ]);

  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);

    svg
      .selectAll<SVGGElement, any>("g")
      .select(".progress-circle")
      .attr("r", (d: any) => d.r + 3)
      .attr("stroke-dasharray", (d: any) => 2 * Math.PI * (d.r + 3));
  }, [numericalDimension]);

  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);

    svg
      .selectAll<SVGGElement, any>("g")
      .select(".bar-container-circle")
      .attr("opacity", 0.1)
      .attr("stroke-width", 3)
      .attr("stroke", (d) => (searchedEmeddings ? "#ffffff" : null))
      .attr(
        "stroke-dasharray",
        (d: any) => `${2 * Math.PI * d.r} ${2 * Math.PI * d.r}`,
      )
      .attr("r", (d: any) => Math.max(0, d.r - 6));

    svg
      .selectAll<SVGGElement, any>("g")
      .select(".bar-circle")
      .transition()
      .duration(300)
      .attr("opacity", 0.8)
      .attr("stroke-width", 3)
      .attr("stroke", (d) => (searchedEmeddings ? "#ffffff" : null))
      .attr("stroke-dasharray", (d: any) =>
        searchedEmeddings && d.data.embeddings
          ? `${2 * Math.PI * d.r * Math.abs(cosineSimilarity(searchedEmeddings, d.data.embeddings))} ${
              2 * Math.PI * d.r
            }`
          : `0 ${2 * Math.PI * d.r}`,
      )
      .attr("r", (d: any) => Math.max(0, d.r - 6));
  }, [searchedEmeddings, clusterDimension, numericalDimension, colorDimension]);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = d3.select(svgRef.current);

    // Common cleanup operations
    svg.select("defs").remove();

    // Get all node references
    const fillCircles = svg.selectAll<SVGCircleElement, any>(".fill-circle");
    const barCircles = svg.selectAll<SVGCircleElement, any>(".bar-circle");
    const barContainerCircles = svg.selectAll<SVGCircleElement, any>(
      ".bar-container-circle",
    );
    const progressCircle = svg.selectAll<SVGCircleElement, any>(
      ".progress-circle",
    );

    // Generic style reset for all elements
    const resetStyles = () => {
      // console.log("Resetting styles");
      fillCircles
        .interrupt()
        .attr("filter", null)
        .attr("opacity", 0.8)
        .attr("fill", (d: any) =>
          currentSelectedItems.includes(d.data.id)
            ? "#e5e6e6"
            : getColor(colorDimension)(d.data.color as never),
        )
        .attr("stroke", (d: any) =>
          currentSelectedItems.includes(d.data.id) ? "#a1a1aa" : null,
        )
        .attr("stroke-width", (d: any) =>
          currentSelectedItems.includes(d.data.id) ? 3 : 0,
        );

      barCircles.interrupt().attr("filter", null);
      barContainerCircles.interrupt().attr("filter", null);

      progressCircle
        .interrupt()
        .attr("stroke-dashoffset", (d: any) => 2 * Math.PI * (d.r + 3))
        .attr("stroke", "#00b5ff")
        .attr("stroke-opacity", 0);
    };

    // Handle hover item state effects
    const handleHoverItem = () => {
      // console.log("Hovered on feedback", hoveredItem);
      // Create glow filter for hover effect
      const defs = svg.append("defs");
      defs
        .append("filter")
        .attr("id", "glow")
        .append("feGaussianBlur")
        .attr("stdDeviation", "1.5")
        .attr("result", "coloredBlur");

      // Highlight hovered item
      fillCircles.filter((d: any) => d.data.id === hoveredItem).attr("opacity", 1);

      // Animate progress circle
      progressCircle
        .filter((d: any) => d.data.id === hoveredItem)
        .attr("stroke-opacity", 1)
        .attr("stroke-dashoffset", 0);

      // Cache embeddings data for performance
      const hoveredEmbeddings = allFeedback.find(
        (item) => item.id === hoveredItem,
      )?.embeddings as number[];

      // Reusable similarity effect applicator
      const applySimilarityEffects = (selection: any) => {
        selection.attr("filter", (d: any) =>
          hoveredEmbeddings && d.data.embeddings && Math.abs(cosineSimilarity(hoveredEmbeddings, d.data.embeddings)) <
          similarityThreshold
            ? "url(#glow)"
            : null,
        );
      };

      // Apply effects to non-hovered items
      fillCircles
        .filter((d: any) => d.data.id !== hoveredItem)
        .transition()
        .duration(300)
        .call(applySimilarityEffects)
        .call((selection) => {
          selection
            .attr("opacity", (d: any) =>
             (hoveredEmbeddings && d.data.embeddings && Math.abs(cosineSimilarity(hoveredEmbeddings, d.data.embeddings)) >
                similarityThreshold) || currentSelectedItems.includes(d.data.id)
                ? 1
                : 0.8,
            )
            .attr("stroke", function (d: any) {
              if (
               hoveredEmbeddings && d.data.embeddings && Math.abs(
                  cosineSimilarity(hoveredEmbeddings, d.data.embeddings),
                ) > similarityThreshold
              ) {
                const fillColor = d3.select(this).attr("fill");
                const color = d3.hsl(fillColor);

                if (!color.displayable()) return "#333";

                color.l = Math.max(0, color.l * 0.8);
                return color.toString();
              }
              return null;
            })
            .attr("stroke-width", (d: any) =>
             hoveredEmbeddings && d.data.embeddings && Math.abs(cosineSimilarity(hoveredEmbeddings, d.data.embeddings)) >
              similarityThreshold
                ? 3
                : 0,
            );
        });
    };

    const handleCurrentReferenceSentence = () => {
      // Highlight hovered item
      fillCircles
        .filter((d: any) => d.data.sentences && d.data.sentences.includes(currentReferenceSentence))
        .attr("opacity", 1)
        .attr("stroke", function (d: any) {
          const fillColor = d3.select(this).attr("fill");
          const color = d3.hsl(fillColor);

          if (!color.displayable()) return "#333";

          color.l = Math.max(0, color.l * 0.7);
          return color.toString();
        })
        .attr("stroke-width", 3);
    };

    const handleHoverSentence = () => {
      // console.log("Hovered on sentence", hoveredSentence);
      // Create glow filter for hover effect
      const defs = svg.append("defs");
      defs
        .append("filter")
        .attr("id", "glow")
        .append("feGaussianBlur")
        .attr("stdDeviation", "1.5")
        .attr("result", "coloredBlur");

      // Highlight hovered item
      fillCircles
        .filter((d: any) => d.data.sentences && d.data.sentences.includes(hoveredSentence))
        .attr("opacity", 1);

      // Reusable similarity effect applicator
      const applySimilarityEffects = (selection: any) => {
        selection.attr("filter", (d: any) =>
          d.data.sentences && d.data.sentences.includes(hoveredSentence) ? null : "url(#glow)",
        );
      };

      // Apply effects to non-hovered items
      fillCircles
        .filter((d: any) => d.data.id !== hoveredItem)
        .transition()
        .duration(300)
        .call(applySimilarityEffects)
        .call((selection) => {
          selection
            .attr("opacity", (d: any) =>
              d.data.sentences && d.data.sentences.includes(hoveredSentence) ? 1 : 0.8,
            )
            .attr("stroke", function (d: any) {
              if (d.data.sentences && d.data.sentences.includes(hoveredSentence)) {
                const fillColor = d3.select(this).attr("fill");
                const color = d3.hsl(fillColor);

                if (!color.displayable()) return "#333";

                color.l = Math.max(0, color.l * 0.7);
                return color.toString();
              }
              return null;
            })
            .attr("stroke-width", (d: any) =>
              d.data.sentences && d.data.sentences.includes(hoveredSentence) ? 3 : 0,
            );
        });
    };

    const handleHoverProvider = () => {
      // console.log("Hovered on provider", hoveredProvider);
      // Create glow filter for hover effect
      const defs = svg.append("defs");
      defs
        .append("filter")
        .attr("id", "glow")
        .append("feGaussianBlur")
        .attr("stdDeviation", "1.5")
        .attr("result", "coloredBlur");

      // Highlight hovered item
      fillCircles
        .filter((d: any) => d.data.source === hoveredProvider)
        .attr("opacity", 1);

      // Reusable similarity effect applicator
      const applySimilarityEffects = (selection: any) => {
        selection.attr("filter", (d: any) =>
          d.data.source === hoveredProvider ? null : "url(#glow)",
        );
      };

      // Apply effects to non-hovered items
      fillCircles
        .filter((d: any) => d.data.id !== hoveredItem)
        .transition()
        .duration(300)
        .call(applySimilarityEffects)
        .call((selection) => {
          selection
            .attr("opacity", (d: any) =>
              d.data.source === hoveredProvider ? 1 : 0.8,
            )
            .attr("stroke", function (d: any) {
              if (d.data.source === hoveredProvider) {
                const fillColor = d3.select(this).attr("fill");
                const color = d3.hsl(fillColor);

                if (!color.displayable()) return "#333";

                color.l = Math.max(0, color.l * 0.7);
                return color.toString();
              }
              return null;
            })
            .attr("stroke-width", (d: any) =>
              d.data.source === hoveredProvider ? 3 : 0,
            );
        });
    };

    // Execute main logic flow
    resetStyles();
    hoveredItem
      ? handleHoverItem()
      : hoveredSentence
        ? handleHoverSentence()
        : hoveredProvider
          ? handleHoverProvider()
          : currentReferenceSentence !== null
            ? handleCurrentReferenceSentence()
            : null;
  }, [
    hoveredSentence,
    hoveredProvider,
    hoveredItem,
    similarityThreshold,
    allFeedback,
    currentSelectedItems,
    currentReferenceSentence,
  ]);

  return (
    <div ref={containerRef} className={cn(props.classes, "relative w-full h-full")}>
      {dimensions && (
        <svg
          ref={svgRef}
          width={dimensions.width}
          height={dimensions.height}
          className="cursor-pointer absolute top-0 left-0 z-0"
        ></svg>
      )}
      <Menu classes="absolute top-0 left-1 w-full" />
      <PrepStation />
      <Legend classes="absolute bottom-2 left-3 z-50" minR={minR} maxR={maxR} />
    </div>
  );
};

const centroid = (nodes: any[]) => {
  let x = 0,
    y = 0,
    z = 0;
  for (const d of nodes) {
    let k = d.r ** 2;
    x += d.x * k;
    y += d.y * k;
    z += k;
  }
  return { x: x / z, y: y / z };
};

// Define forces
const forceCluster = (nodes: any[]) => {
  const strength = 0.2;

  function force(alpha: number) {
    const centroids = d3.rollup(nodes, centroid, (d) => d.data.group);
    const l = alpha * strength;
    for (const d of nodes) {
      const { x: cx, y: cy } = centroids.get(d.data.group)!;
      d.vx -= (d.x - cx) * l;
      d.vy -= (d.y - cy) * l;
    }
  }

  // force.initialize = (_: any) => (nodes = _);

  return force;
};

const forceCollide = (nodes: any[]) => {
  const alpha = 0.3; // Fixed for greater rigidity
  const padding1 = 3; // Separation between same-color nodes
  const padding2 = 40; // Separation between different-color nodes
  let maxRadius: number;

  function force() {
    const quadtree = d3.quadtree(
      nodes,
      (d) => d.x!,
      (d) => d.y!,
    );

    for (const d of nodes) {
      const r = d.r + maxRadius;
      const nx1 = d.x! - r,
        ny1 = d.y! - r;
      const nx2 = d.x! + r,
        ny2 = d.y! + r;

      quadtree.visit((q, x1, y1, x2, y2) => {
        if (!q.length) {
          if ('data' in q && q.data !== d) {
            const qNode = q.data as any; // Safe cast
            const dNode = d as any; // Safe cast

            const r =
              dNode.r +
              qNode.r +
              (dNode.data.group === qNode.data.group ? padding1 : padding2);
            let x = dNode.x! - qNode.x!,
              y = dNode.y! - qNode.y!,
              l = Math.hypot(x, y);

            if (l < r) {
              l = ((l - r) / l) * alpha;
              dNode.x! -= x *= l;
              dNode.y! -= y *= l;
              qNode.x! += x;
              qNode.y! += y;
            }
          }
        }
        return x1 > nx2 || x2 < nx1 || y1 > ny2 || y2 < ny1;
      });
    }
  }

  // initialize
  maxRadius = d3.max(nodes, (d: any) => d.r)! + Math.max(padding1, padding2);

  return force;
};

export default FeedbackVis;

import { Line as DreiLine, Text } from "@react-three/drei";
import {
  useRef,
  useMemo,
  useEffect,
  useCallback,
  type ComponentRef,
} from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type {
  Relationship,
  RelationshipLinesProps,
  RelationshipLineProps,
} from "../../types";
import { TABLE_RADIUS, RELATIONSHIP_LINE_Y_OFFSET } from "../../constants";
import { usePressGesture } from "../../hooks/use-press-gesture";
import {
  getLineStyle,
  getTableSurfacePoint,
  CardinalityNotation,
} from "../../index";
import { buildRelationshipGraph } from "../../utils/build-relationship-graph";
import { isTableUnderPointer } from "../tables/table-utils";

export function RelationshipLines({
  schema,
  selectedRelationship,
  hoveredRelationship,
  selectedTable,
  onSelect,
  onHover,
  onLongPress,
  animatedPositionsRef,
  isAnimating,
  visibleTableNames,
}: RelationshipLinesProps) {
  const isLargeSchema = schema.tables.length > 50;
  const relationships = useMemo<Relationship[]>(
    () => buildRelationshipGraph({ schema, visibleTableNames }),
    [schema, visibleTableNames]
  );

  return (
    <group>
      {relationships.map((relationship) => {
        const isSelected = selectedRelationship?.id === relationship.id;
        const isHovered = hoveredRelationship?.id === relationship.id;
        // Highlight relationships connected to selected table
        const isConnectedToSelectedTable = selectedTable
          ? relationship.fromTable === selectedTable.name ||
            relationship.toTable === selectedTable.name
          : false;

        const lineStyle = getLineStyle(
          isSelected,
          isHovered,
          isConnectedToSelectedTable
        );

        return (
          <RelationshipLine
            key={relationship.id}
            relationship={relationship}
            isSelected={isSelected}
            isHovered={isHovered}
            lineColor={lineStyle.color}
            lineOpacity={lineStyle.opacity}
            lineWidth={lineStyle.width}
            onSelect={onSelect}
            onHover={onHover}
            onLongPress={onLongPress}
            animatedPositionsRef={animatedPositionsRef}
            isAnimating={isAnimating}
            schema={schema}
            showLabel={
              !isLargeSchema ||
              isSelected ||
              isHovered ||
              isConnectedToSelectedTable
            }
          />
        );
      })}
    </group>
  );
}

function RelationshipLine({
  relationship,
  isSelected,
  isHovered,
  lineColor,
  lineOpacity,
  lineWidth,
  onSelect,
  onHover,
  onLongPress,
  animatedPositionsRef,
  isAnimating,
  schema,
  showLabel = true,
}: RelationshipLineProps) {
  const tubeRef = useRef<THREE.Mesh>(null);
  const textRef = useRef<THREE.Group>(null);
  const lineRef = useRef<ComponentRef<typeof DreiLine> | null>(null);
  const labelOffsetRef = useRef(0.3);
  const labelHoverScaleRef = useRef(1);
  const currentLineWidthRef = useRef(lineWidth);
  const isTubeHoveredRef = useRef(false);
  const { camera } = useThree();

  // Initial points for DreiLine (only computed once per relationship)
  const initialPoints = useMemo(
    () => [relationship.points[0].clone(), relationship.points[1].clone()],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relationship.id]
  );
  // Mutable ref for tracking current positions in useFrame without re-renders
  const currentPointsRef = useRef<THREE.Vector3[]>(initialPoints);

  // Create table lookup map once (memoized)
  const tableLookupRef = useRef<Map<string, (typeof schema.tables)[0]>>(
    new Map()
  );
  useEffect(() => {
    const lookup = new Map();
    schema.tables.forEach((table) => {
      lookup.set(table.name, table);
    });
    tableLookupRef.current = lookup;
  }, [schema]);

  // Reuse Vector3 objects to avoid allocations every frame
  const fromCenterRef = useRef(new THREE.Vector3());
  const toCenterRef = useRef(new THREE.Vector3());
  const directionRef = useRef(new THREE.Vector3());
  const fromPosRef = useRef(new THREE.Vector3());
  const toPosRef = useRef(new THREE.Vector3());
  const midpointRef = useRef(new THREE.Vector3());

  // Create a tube geometry along the curve for click detection
  // Use useMemo to avoid recreating geometry on every render
  const tubeGeometry = useMemo(
    // use fewer segments for straight tubes
    () => new THREE.TubeGeometry(relationship.curve, 8, 0.15, 8, false),
    [relationship.curve]
  );

  // Cleanup geometry on unmount
  useEffect(() => {
    return () => {
      tubeGeometry.dispose();
    };
  }, [tubeGeometry]);

  const { begin, isClick } = usePressGesture({
    onLongPress: () => {
      onLongPress?.(relationship);
    },
  });

  // The hit tube is wider than the visible line, so a table under the
  // pointer takes the event and the tube lets it pass.
  const handleClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      if (isTableUnderPointer(e.intersections)) {
        return;
      }
      e.stopPropagation();
      if (isClick() && onSelect) {
        onSelect(relationship);
      }
    },
    [isClick, onSelect, relationship]
  );

  const handlePointerOver = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (isTableUnderPointer(e.intersections)) {
        return;
      }
      e.stopPropagation();
      isTubeHoveredRef.current = true;
      if (onHover) {
        onHover(relationship);
      }
      document.body.style.cursor = "pointer";
    },
    [onHover, relationship]
  );

  const handlePointerOut = useCallback(() => {
    if (!isTubeHoveredRef.current) {
      return;
    }
    isTubeHoveredRef.current = false;
    if (onHover) {
      onHover(null);
    }
    document.body.style.cursor = "default";
  }, [onHover]);

  // Update line points dynamically based on animated table positions
  useFrame(() => {
    // Smooth line-width transition (milder "shape" hover)
    currentLineWidthRef.current = THREE.MathUtils.lerp(
      currentLineWidthRef.current,
      lineWidth,
      0.15
    );
    if (lineRef.current) {
      const material = (
        lineRef.current as unknown as {
          material?: { linewidth?: number };
        }
      ).material;
      if (material) {
        material.linewidth = currentLineWidthRef.current;
      }
    }

    // Use lookup map instead of find() for better performance
    const fromTable = tableLookupRef.current.get(relationship.fromTable);
    const toTable = tableLookupRef.current.get(relationship.toTable);

    if (fromTable && toTable) {
      const fromTablePos =
        (isAnimating &&
          animatedPositionsRef?.current.get(relationship.fromTable)) ||
        fromTable.position;
      const toTablePos =
        (isAnimating &&
          animatedPositionsRef?.current.get(relationship.toTable)) ||
        toTable.position;

      // Reuse Vector3 objects instead of creating new ones
      fromCenterRef.current.set(...fromTablePos);
      toCenterRef.current.set(...toTablePos);

      fromCenterRef.current.y += RELATIONSHIP_LINE_Y_OFFSET;
      toCenterRef.current.y += RELATIONSHIP_LINE_Y_OFFSET;

      // Calculate direction from from table to to table
      directionRef.current
        .subVectors(toCenterRef.current, fromCenterRef.current)
        .normalize();

      // Move start/end points to table surface
      getTableSurfacePoint(
        fromCenterRef.current,
        directionRef.current,
        TABLE_RADIUS,
        fromPosRef.current
      );
      getTableSurfacePoint(
        toCenterRef.current,
        directionRef.current.clone().multiplyScalar(-1),
        TABLE_RADIUS,
        toPosRef.current
      );

      // Directly update line geometry via ref (no state update, no re-render)
      const hasChanged =
        currentPointsRef.current[0].distanceTo(fromPosRef.current) > 0.001 ||
        currentPointsRef.current[1].distanceTo(toPosRef.current) > 0.001;

      if (hasChanged) {
        currentPointsRef.current[0].copy(fromPosRef.current);
        currentPointsRef.current[1].copy(toPosRef.current);

        // Directly update the Line2 geometry if available
        if (lineRef.current) {
          const geom = (
            lineRef.current as unknown as { geometry?: THREE.BufferGeometry }
          ).geometry;
          if (geom) {
            const posAttr = geom.getAttribute("instanceStart") as
              | THREE.BufferAttribute
              | undefined;
            const endAttr = geom.getAttribute("instanceEnd") as
              | THREE.BufferAttribute
              | undefined;
            if (posAttr && endAttr) {
              posAttr.setXYZ(
                0,
                fromPosRef.current.x,
                fromPosRef.current.y,
                fromPosRef.current.z
              );
              endAttr.setXYZ(
                0,
                toPosRef.current.x,
                toPosRef.current.y,
                toPosRef.current.z
              );
              posAttr.needsUpdate = true;
              endAttr.needsUpdate = true;
              geom.computeBoundingSphere();
            }
          }
        }
      }

      // Update midpoint for label positioning
      midpointRef.current
        .addVectors(fromPosRef.current, toPosRef.current)
        .multiplyScalar(0.5);

      // Position label above or below based on camera perspective
      if (showLabel && textRef.current) {
        // Check if camera is above or below the relationship midpoint
        const cameraIsAbove = camera.position.y > midpointRef.current.y;
        const targetOffset = cameraIsAbove ? 0.3 : -0.3;

        // Smoothly transition the label offset
        labelOffsetRef.current = THREE.MathUtils.lerp(
          labelOffsetRef.current,
          targetOffset,
          0.1
        );

        // Set the position first, then look at camera
        textRef.current.position.set(
          midpointRef.current.x,
          midpointRef.current.y + labelOffsetRef.current,
          midpointRef.current.z
        );
        textRef.current.lookAt(camera.position);

        // Label scales more than the line, with the same smooth hover as tables
        const targetLabelScale = isHovered ? 1.5 : isSelected ? 1.2 : 1;
        labelHoverScaleRef.current = THREE.MathUtils.lerp(
          labelHoverScaleRef.current,
          targetLabelScale,
          0.15
        );
        textRef.current.scale.setScalar(labelHoverScaleRef.current);
      }
    }
  });

  return (
    <group>
      {/* Invisible tube for click detection */}
      <mesh
        ref={tubeRef}
        geometry={tubeGeometry}
        onClick={handleClick}
        onPointerDown={(e) => {
          if (isTableUnderPointer(e.intersections)) {
            return;
          }
          e.stopPropagation();
          begin(e);
        }}
        onPointerUp={(e) => {
          if (isTableUnderPointer(e.intersections)) {
            return;
          }
          e.stopPropagation();
        }}
        onPointerCancel={(e) => {
          if (isTableUnderPointer(e.intersections)) {
            return;
          }
          e.stopPropagation();
        }}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      >
        <meshBasicMaterial visible={false} />
      </mesh>

      {/* Visible line — width is animated in useFrame for smooth hover */}
      <DreiLine
        ref={lineRef}
        points={initialPoints}
        color={lineColor}
        lineWidth={2.5}
        transparent
        opacity={lineOpacity}
      />

      {/* Label - hidden for large schemas unless selected/hovered */}
      {showLabel && (
        <group ref={textRef}>
          <Text
            position={[0, 0, 0]}
            fontSize={0.15}
            color={isSelected ? "#ffffff" : isHovered ? "#ffffff" : "#94a3b8"}
            anchorX="center"
            anchorY="middle"
            outlineWidth={isHovered ? 0.02 : isSelected ? 0.015 : 0.01}
            outlineColor="#000000"
          >
            {relationship.fkColumn} → {relationship.pkColumn}
          </Text>
        </group>
      )}

      {/* ERD-style cardinality notation (only for selected relationships) */}
      {isSelected && (
        <CardinalityNotation
          relationship={relationship}
          lineColor={lineColor}
        />
      )}
    </group>
  );
}

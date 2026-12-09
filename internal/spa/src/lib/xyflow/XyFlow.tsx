import { forwardRef, type HTMLAttributes } from 'react'
import { ReactFlow, type ReactFlowProps } from '@xyflow/react'
import { cn } from '@/lib/cn'

/** Fills the parent box. Interaction flags stay on the caller's ReactFlow props. */
export function XyFlow({ className, style, proOptions, ...props }: ReactFlowProps) {
  return (
    <ReactFlow
      proOptions={{ hideAttribution: true, ...proOptions }}
      className={cn('kg-xyflow', className)}
      style={{ width: '100%', height: '100%', ...style }}
      {...props}
    />
  )
}

export const XyFlowHost = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function XyFlowHost({ className, children, ...rest }, ref) {
    return (
      <div ref={ref} className={cn('kg-xyflow-host', className)} {...rest}>
        {children}
      </div>
    )
  },
)

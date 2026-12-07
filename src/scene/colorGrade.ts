import * as THREE from 'three'

/**
 * The game's colour grade, done inside tone mapping so it costs nothing extra per frame
 * (no post-processing pass): every material's final colour already goes through it.
 *
 * A gentle split tone (cool, slightly blue shadows; warm sunlit highlights), a touch more
 * saturation in the mid-tones, and a soft lift so deep shade under the trees never goes to
 * flat black, then the same ACES filmic curve the game used before.
 * Call installColorGrade() once, before the first frame, and set renderer.toneMapping to
 * THREE.CustomToneMapping.
 */
let installed = false
export function installColorGrade() {
  if (installed) return
  installed = true
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    /* glsl */ `
    vec3 CustomToneMapping( vec3 color ) {
      float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
      // Shadows lean cool, highlights warm.
      color *= mix( vec3( 0.95, 0.99, 1.07 ), vec3( 1.0 ), smoothstep( 0.0, 0.35, l ) );
      color *= mix( vec3( 1.0 ), vec3( 1.05, 1.0, 0.93 ), smoothstep( 0.45, 1.6, l ) );
      // A little more colour in the mid-tones, less in the brightest sky.
      float sat = 1.12 - 0.1 * smoothstep( 0.8, 2.0, l );
      color = max( mix( vec3( l ), color, sat ), 0.0 );
      // Soft toe lift: the darkest shade keeps some air in it.
      color += vec3( 0.004, 0.006, 0.009 ) * ( 1.0 - smoothstep( 0.0, 0.08, l ) );
      return ACESFilmicToneMapping( color );
    }`,
  )
}

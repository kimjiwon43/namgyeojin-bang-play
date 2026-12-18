import * as T from 'three';

// Keep the UV plane for brush input, but shade dust on the actual surface.
// The object-to-brush transform stays constant when the furniture moves.
export function surfaceDust(f, model, cleanables) {
  const cl=cleanables.find(c=>c.mesh.parent===f.group && !c.id.endsWith('_dust'));
  if(!cl)return;
  const plane=cl.mesh;
  const {width,height}=plane.geometry.parameters;
  f.group.updateWorldMatrix(true,true);
  const projection=new T.Matrix4().makeScale(1/width,1/height,1)
    .multiply(plane.matrixWorld.clone().invert());
  plane.material.visible=false;
  const apply=o=>{
    if(!o.isMesh || o===plane || o.userData.keep)return;
    const local=projection.clone().multiply(o.matrixWorld);
    const coat=source=>{
      const mat=source.clone();
      mat.customProgramCacheKey=()=> 'brushDust1';
      mat.onBeforeCompile=shader=>{
        shader.uniforms.brushSpace={value:local};
        shader.uniforms.brushMap={value:cl.tex};
        shader.uniforms.brushOpacity={get value(){return plane.visible?plane.material.opacity*(f.kind==='bookshelf' ? .18 : .68):0}};
        shader.vertexShader='uniform mat4 brushSpace; varying vec3 brushCoord;\n'+shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nbrushCoord=(brushSpace*vec4(position,1.)).xyz;');
        shader.fragmentShader='uniform sampler2D brushMap; uniform float brushOpacity; varying vec3 brushCoord;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          vec2 uvDust=brushCoord.xy+0.5;
          if(all(greaterThanEqual(uvDust,vec2(0.))) && all(lessThanEqual(uvDust,vec2(1.)))){
            vec4 dust=texture2D(brushMap,uvDust);
            float amount=dust.a*brushOpacity*(1.-smoothstep(.18,.42,abs(brushCoord.z)));
            diffuseColor.rgb=mix(diffuseColor.rgb,dust.rgb*.67,amount*.74);
          }`);
      };
      return mat;
    };
    o.material=Array.isArray(o.material)?o.material.map(coat):coat(o.material);
  };
  model.traverse(apply);
}

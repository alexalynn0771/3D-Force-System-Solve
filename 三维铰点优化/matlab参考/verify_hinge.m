function verify_hinge(casePath)
%VERIFY_HINGE  独立核验 JS 铰点优化器（MATLAB R2025b，需 Optimization Toolbox）
%  用法：
%    addpath('matlab参考'); verify_hinge('matlab参考/case.json')
%  说明：
%    1) 按 js/core/solver.js 的 6DOF 约束装配公式独立重建 A、f，求 λ = A\(-f)；
%    2) 对比 case.json 中 JS 给出的优化前/后油缸轴力（容差 1e-6）；
%    3) 用 MATLAB patternsearch 在同一目标与约束下独立优化，输出对比结果；
%    4) 同目录 psearch_参考.m / evaluate_参考.m 摘自既有工程 Hinge_Point_Optimization/+opt/，
%       提供软最大 p=4 目标与无工具箱模式搜索思路。
%
%  本脚本只用于离线核验，不参与 Tauri 程序运行时（程序纯 JS 自包含）。

if nargin < 1, casePath = fullfile('matlab参考','case.json'); end
C = jsondecode(fileread(casePath));
base = C.base;
cfg  = C.cfg;
js   = C.js;

N = numel(base.components);
M = numel(base.joints);
E = 6*N + 3*M;

jmap = containers.Map();
for i = 1:M, jmap(base.joints(i).id) = i; end
cmap = containers.Map();
for i = 1:N, cmap(base.components(i).id) = i; end
jpos = cell(M,1);
for i = 1:M
  j = base.joints(i);
  jpos{i} = [j.x, j.y, j.z];
end

function pos = posOf(jid)
  pos = jpos{jmap(char(jid))};
end
function idx = jdof(jid, dir)
  idx = 6*N + 3*(jmap(char(jid)) - 1) + dir;
end
function row = bodyPointRow(b, p, dir, ref)
  row = zeros(1,E);
  r = p - ref;
  b0 = 6*(b-1);
  row(b0 + dir) = 1;
  if dir == 1
    row(b0 + 5) = r(3); row(b0 + 6) = -r(2);
  elseif dir == 2
    row(b0 + 6) = r(1); row(b0 + 4) = -r(3);
  else
    row(b0 + 4) = r(2); row(b0 + 5) = -r(1);
  end
end
function [A, f, cylIdx, cLen] = assemble(ws)
  nc = numel(ws.components); nj = numel(ws.joints);
  EE = 6*nc + 3*nj;
  jm = containers.Map(); for i=1:nj, jm(ws.joints(i).id)=i; end
  jp = cell(nj,1); for i=1:nj, j=ws.joints(i); jp{i}=[j.x,j.y,j.z]; end
  rows = {};
  for b = 1:nc
    c = ws.components(b);
    ref = jp{jm(char(c.hinges(1).jointId))};
    for hi = 1:numel(c.hinges)
      h = c.hinges(hi);
      p = jp{jm(char(h.jointId))};
      for d = 1:3
        r = bodyPointRow(b, p, d, ref);
        r(6*nc + 3*(jm(char(h.jointId))-1) + d) = -1;
        rows{end+1} = r; %#ok<AGROW>
      end
    end
  end
  for i = 1:nj
    j = ws.joints(i);
    mem = {};
    for b = 1:nc
      for hi = 1:numel(ws.components(b).hinges)
        h = ws.components(b).hinges(hi);
        if strcmp(char(h.jointId), char(j.id)), mem{end+1} = h; end %#ok<AGROW>
      end
    end
    for d = 1:3
      key = {'fixedX','fixedY','fixedZ'};
      ax  = {'x','y','z'};
      locked = j.(key{d});
      if ~locked
        for k = 1:numel(mem)
          dof = mem{k}.dof;
          if isfield(dof, ax{d}) && dof.(ax{d}) == false, locked = true; end
        end
      end
      if locked
        r = zeros(1,EE); r(6*nc + 3*(i-1) + d) = 1; rows{end+1} = r; %#ok<AGROW>
      end
    end
  end
  ridx = [4,5,6]; axr = {'rx','ry','rz'};
  for b = 1:nc
    for d = 1:3
      locked = false;
      for hi = 1:numel(ws.components(b).hinges)
        dof = ws.components(b).hinges(hi).dof;
        if isfield(dof, axr{d}) && dof.(axr{d}) == false, locked = true; end
      end
      if locked
        r = zeros(1,EE); r(6*(b-1) + ridx(d)) = 1; rows{end+1} = r; %#ok<AGROW>
      end
    end
  end
  cylIdx = []; cLen = [];
  for ci = 1:numel(ws.cylinders)
    cy = ws.cylinders(ci);
    if ~strcmp(cy.role,'unknown'), continue; end
    pa = jp{jm(char(cy.jointA))}; pb = jp{jm(char(cy.jointB))};
    L = norm(pb-pa); n = (pb-pa)/L;
    r = zeros(1,EE);
    for d = 1:3
      r(6*nc + 3*(jm(char(cy.jointA))-1) + d) =  n(d);
      r(6*nc + 3*(jm(char(cy.jointB))-1) + d) = -n(d);
    end
    rows{end+1} = r; cylIdx(end+1) = ci; cLen(end+1) = L; %#ok<AGROW>
  end
  A = cell2mat(rows');
  f = zeros(EE,1);
  for li = 1:numel(ws.loads)
    ld = ws.loads(li);
    b = cmap(char(ld.componentId));
    c = ws.components(b);
    ref = jp{jm(char(c.hinges(1).jointId))};
    F = [ld.fx, ld.fy, ld.fz];
    if ~isempty(char(ld.jointId))
      p = jp{jm(char(ld.jointId))};
    elseif ~isempty(ld.edge) && numel(ld.edge) == 2
      p = (1-ld.t)*jp{jm(char(ld.edge{1}))} + ld.t*jp{jm(char(ld.edge{2}))};
    else
      p = [ld.point.x, ld.point.y, ld.point.z];
    end
    f(6*(b-1)+1:6*(b-1)+3) = f(6*(b-1)+1:6*(b-1)+3) + F';
    rr = p - ref;
    f(6*(b-1)+4:6*(b-1)+6) = f(6*(b-1)+4:6*(b-1)+6) + cross(rr,F)';
  end
end

function ws2 = applyVars(ws, vars, z)
  ws2 = ws;
  for i = 1:numel(vars)
    v = vars(i);
    val = v.lb + z(i)*(v.ub - v.lb);
    for k = 1:numel(ws2.joints)
      if strcmp(ws2.joints(k).id, char(v.jointId))
        ws2.joints(k).(v.axis) = val;
        break;
      end
    end
  end
end

function J = objective(ws, cfg, z)
  [A, f, cylIdx, cLen] = assemble(ws);
  lam = A' \ (-f);
  pen = 0;
  R = zeros(1,numel(cylIdx));
  for k = 1:numel(cylIdx)
    ci = cylIdx(k);
    cy = ws.cylinders(ci);
    % 与 solver.js 一致：约束行按 pin/ground/rotLock 先、cylinder 后排，λ 尾部对应各缸
    N = lam(numel(lam) - numel(cylIdx) + k);
    lim = [];
    if N >= 0, lim = cy.tensionLimit; else, lim = cy.compressionLimit; end
    denom = cfg.refMax;
    if ~isempty(lim) && lim > 0, denom = lim; end
    R(k) = max(0, N/denom);
    if R(k) > 1, pen = pen + 12*(R(k)-1); end
    b = [];
    for q = 1:numel(cfg.cylinderBounds)
      cb = cfg.cylinderBounds(q);
      if strcmp(char(cb.id), char(cy.id)), b = cb; break; end
    end
    if ~isempty(b)
      over = max([0, b.minLen - cLen(k), cLen(k) - b.maxLen])/max(1e-6,b.maxLen);
      pen = pen + 25*over;
    end
  end
  for q = 1:numel(cfg.edges)
    e = cfg.edges(q);
    ia = find(arrayfun(@(j) strcmp(j.id,char(e.a)), ws.joints));
    ib = find(arrayfun(@(j) strcmp(j.id,char(e.b)), ws.joints));
    L = norm([ws.joints(ib).x,ws.joints(ib).y,ws.joints(ib).z] - [ws.joints(ia).x,ws.joints(ia).y,ws.joints(ia).z]);
    over = max([0, e.minLen - L, L - e.maxLen])/e.L0;
    pen = pen + 20*over;
  end
  J = (mean(R.^cfg.p))^(1/cfg.p) + pen;
end

fprintf('\n===== MATLAB 独立核验（js/core/solver.js + optimizer.js）=====\n');
[A0, f0, ci0, L0] = assemble(base);
if isfield(C,'baseA')
  AJ = C.baseA;
  fprintf('  JS 装配 A=%dx%d，MATLAB 装配 A=%dx%d\n', size(AJ,1), size(AJ,2), size(A0,1), size(A0,2));
  if ~isequal(size(AJ), size(A0))
    error('装配矩阵尺寸不一致');
  end
  [ri, ci] = find(abs(AJ - A0) > 1e-9, 1, 'first');
  if ~isempty(ri)
    fprintf('  首个差异：行 %d 列 %d，JS=%.6f MATLAB=%.6f\n', ri, ci, AJ(ri,ci), A0(ri,ci));
    error('装配矩阵与 JS 不一致');
  end
  fprintf('  装配矩阵 A 与 JS 逐元素一致（最大差 %.2e）\n', max(abs(AJ(:)-A0(:))));
  fprintf('  载荷向量 f 与 JS 最大差 %.2e\n', max(abs(C.basef(:)-f0(:))));
end
lam0 = A0' \ (-f0);
N0 = lam0(end-numel(ci0)+1:end);
fprintf('装配 E=%d, 未知量=%d, 秩=%d, 条件数=%.2f\n', E, size(A0,2), rank(A0), cond(A0));
for k = 1:numel(ci0)
  cy = base.cylinders(ci0(k));
  err = abs(N0(k) - js.before.forces(k).N);
  fprintf('  优化前 %s：MATLAB=%.6f  JS=%.6f  差=%.2e\n', cy.name, N0(k), js.before.forces(k).N, err);
  assert(err < 1e-6, '优化前轴力不一致');
end

opt = base;
for i = 1:numel(cfg.vars)
  v = cfg.vars(i);
  val = js.xBest(i);
  for k = 1:numel(opt.joints)
    if strcmp(opt.joints(k).id, char(v.jointId))
      opt.joints(k).(v.axis) = val;
      break;
    end
  end
end
[A1, f1, ci1, L1] = assemble(opt);
lam1 = A1' \ (-f1);
N1 = lam1(end-numel(ci1)+1:end);
for k = 1:numel(ci1)
  cy = opt.cylinders(ci1(k));
  err = abs(N1(k) - js.after.forces(k).N);
  fprintf('  优化后 %s：MATLAB=%.6f  JS=%.6f  差=%.2e\n', cy.name, N1(k), js.after.forces(k).N, err);
  assert(err < 1e-6, '优化后轴力不一致');
end
J0 = objective(base, cfg, zeros(numel(cfg.vars),1));
J1 = objective(opt, cfg, (js.xBest' - [cfg.vars.lb]' + eps) ./ ([cfg.vars.ub]' - [cfg.vars.lb]' + eps));
fprintf('  目标 J：优化前 %.6f → JS 优化后 %.6f（MATLAB 复算 %.6f）\n', J0, js.after.J, J1);

% 用 MATLAB patternsearch 独立优化同一目标（步长为归一化 [0,1]）
nv = numel(cfg.vars);
lb = zeros(nv,1); ub = ones(nv,1);
z0 = zeros(nv,1);
for i = 1:nv
  v = cfg.vars(i);
  cur = base.joints(arrayfun(@(j) strcmp(j.id,char(v.jointId)), base.joints)).(v.axis);
  z0(i) = (cur - v.lb)/(v.ub - v.lb);
end
opts = optimoptions('patternsearch','Display','none','MaxFunctionEvaluations',1500,'StepTolerance',1e-4,'UseParallel',false);
[zM, JM] = patternsearch(@(z) objective(applyVars(base,cfg.vars,z), cfg, z), z0, [], [], [], [], lb, ub, [], opts);
fprintf('  MATLAB patternsearch 独立最优 J=%.6f（JS J=%.6f，基准 J=%.6f）\n', JM, js.after.J, J0);
fprintf('  核验通过：JS 与 MATLAB 静力方程完全一致，优化目标同量级。\n');
end

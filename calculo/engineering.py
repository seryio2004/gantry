"""Small bounded engineering jobs. Units at the API boundary are mm, N and MPa."""
import json
import math
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def scalar(value, low=0, high=1e6):
    require(type(value) in (float, int) and low <= value <= high, f'Expected number in [{low}, {high}]')
    return value


def vector(values, scale=1, low=-1e5, high=1e5):
    require(isinstance(values, list) and len(values) == 3, 'Expected XYZ vector')
    return [scalar(v, low, high)*scale for v in values]


def dynamics(a):
    import pybullet as p
    bodies = a['bodies']
    require(1 <= len(bodies) <= 16, 'Use 1–16 bodies')
    steps = round(480 * scalar(a.get('seconds', 1), .05, 10))
    p.connect(p.DIRECT)
    try:
        p.setTimeStep(1/480)
        p.setGravity(*vector(a.get('gravity_m_s2', [0, 0, -9.81]), 1, -100, 100))
        p.setPhysicsEngineParameter(numSolverIterations=80, contactBreakingThreshold=.00015)
        ids, peaks, frames = {}, {}, []
        for b in bodies:
            name = b['id']
            require(isinstance(name, str) and 0 < len(name) <= 32 and name not in ids.values(), 'Unique short IDs required')
            shape = p.createCollisionShape(p.GEOM_BOX, halfExtents=vector(b['size'], .0005, .2, 5000))
            pos = vector(b['center'], .001)
            q = p.getQuaternionFromEuler(vector(b.get('degrees', [0]*3), math.pi/180))
            mass = scalar(b['mass_g'])/1000
            hinge = 'pivot' in b
            if hinge:
                require(mass and 'velocity_mm_s' not in b, 'Hinges need mass and start at rest')
                pivot, axis = vector(b['pivot'], .001), vector(b['axis'])
                require(math.dist(axis, [0]*3) > 1e-6, 'Zero hinge axis')
                offset = [x-y for x, y in zip(pos, pivot)]
                # Link frame at the world pivot. Inertia and collision geometry share a center.
                shape = p.createCollisionShape(p.GEOM_BOX, halfExtents=vector(b['size'], .0005),
                                               collisionFramePosition=offset, collisionFrameOrientation=q)
                uid = p.createMultiBody(baseMass=0, basePosition=pivot, linkMasses=[mass],
                    linkCollisionShapeIndices=[shape], linkVisualShapeIndices=[-1], linkPositions=[[0]*3],
                    linkOrientations=[[0,0,0,1]], linkInertialFramePositions=[offset],
                    linkInertialFrameOrientations=[q], linkParentIndices=[0],
                    linkJointTypes=[p.JOINT_REVOLUTE], linkJointAxis=[axis])
                p.setJointMotorControl2(uid, 0, p.VELOCITY_CONTROL, targetVelocity=0, force=scalar(b.get('brake_nm',0)))
            else:
                uid = p.createMultiBody(mass, shape, -1, pos, q)
                p.resetBaseVelocity(uid, vector(b.get('velocity_mm_s', [0]*3), .001))
            ids[uid] = name
            p.changeDynamics(uid, 0 if hinge else -1, lateralFriction=scalar(b.get('friction', .5), 0, 5),
                             linearDamping=0, angularDamping=0, collisionMargin=.00002)
        for step in range(steps+1):
            if step:
                p.stepSimulation()
                forces = {}
                for c in p.getContactPoints():
                    pair = tuple(sorted([ids[c[1]], ids[c[2]]]))
                    forces[pair] = forces.get(pair, 0) + c[9]
                for pair, force in forces.items():
                    peaks[pair] = max(force, peaks.get(pair, 0))
            if step % max(1, math.ceil(steps/100)) == 0 or step == steps:
                poses = {}
                for uid, name in ids.items():
                    pos, q = p.getLinkState(uid, 0, computeForwardKinematics=True)[:2] if p.getNumJoints(uid) else p.getBasePositionAndOrientation(uid)
                    poses[name] = [round(x*1000, 4) for x in pos] + [round(x, 6) for x in q]
                frames.append(dict(time_s=step/480, poses=poses))
        return dict(frames=frames, peak_normal_n=[dict(pair=k, force=v) for k,v in peaks.items()],
                    limits='XYZ mm + quaternion xyzw. Rigid boxes, fixed world hinges, discrete contacts. Peaks depend on timestep. No deformation or failure.')
    finally:
        p.disconnect()


JOBS = {'dynamics': dynamics}
if __package__:
    from .bead_beam import beam
    from .photo_feedback import feedback
else:
    from bead_beam import beam
    from photo_feedback import feedback
JOBS['beam'] = beam
JOBS['photo'] = feedback

# Loaded on demand: the aerodynamic engine takes a while to import.
def lazy(name):
    def job(a):
        if __package__:
            from . import flight
        else:
            import flight
        return getattr(flight, name)(a)
    return job


JOBS['aero'] = lazy('aero')
JOBS['flight'] = lazy('flight')

if __name__ == '__main__':
    try:
        print(json.dumps(JOBS[sys.argv[1]](json.load(sys.stdin)), allow_nan=False))
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, OSError, ArithmeticError) as err:
        print(json.dumps(dict(error=str(err)[:300])))

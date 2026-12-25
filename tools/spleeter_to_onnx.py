# Spleeter 2stems (MIT, Deezer) -> ONNX (NCHW, T dynamisch, Gewichte fp16)
import numpy as np, tensorflow as tf, onnx
from onnx import helper as h, TensorProto as TP, numpy_helper as nh
R = tf.train.load_checkpoint('/tmp/spl/model'); g = lambda k: R.get_tensor(k)
def unet_tf(x, ci, ti, bi):  # Referenz mit tf.nn (NHWC)
    def bn(y, i): p = 'batch_normalization' + ('' if i == 0 else '_%d' % i); return (y - g(p+'/moving_mean')) / np.sqrt(g(p+'/moving_variance') + 1e-3) * g(p+'/gamma') + g(p+'/beta')
    def cv(y, i): p = 'conv2d' + ('' if i == 0 else '_%d' % i); return tf.nn.conv2d(y, g(p+'/kernel'), 2, 'SAME') + g(p+'/bias')
    def ct(y, i):
        p = 'conv2d_transpose' + ('' if i == 0 else '_%d' % i); k = g(p+'/kernel'); s = tf.shape(y)
        return tf.nn.conv2d_transpose(y, k, [s[0], s[1]*2, s[2]*2, k.shape[2]], 2, 'SAME') + g(p+'/bias')
    convs = []; y = x
    for j in range(6):
        c = cv(y, ci + j); convs.append(c); b = bn(c, bi + j); y = tf.nn.leaky_relu(b, 0.2)
    u = convs[5]
    for j in range(5):
        u = ct(u, ti + j); u = tf.nn.relu(u); u = bn(u, bi + 6 + j); u = tf.concat([convs[4 - j], u], -1)
    u = ct(u, ti + 5); u = tf.nn.relu(u); u = bn(u, bi + 11)
    p = 'conv2d_%d' % (ci + 6); m = tf.sigmoid(tf.nn.conv2d(u, g(p+'/kernel'), 1, 'SAME', dilations=2) + g(p+'/bias'))
    return m * x
nodes, inits = [], []; cnt = [0]
def nm(s): cnt[0] += 1; return '%s_%d' % (s, cnt[0])
def W(arr):  # fp16-Gewicht + Cast nach fp32
    n = nm('w'); inits.append(nh.from_array(arr.astype(np.float16), n)); o = nm('wf'); nodes.append(h.make_node('Cast', [n], [o], to=TP.FLOAT)); return o
def Wf(arr): n = nm('b'); inits.append(nh.from_array(arr.astype(np.float32), n)); return n
pads_same5 = nm('pads'); inits.append(nh.from_array(np.array([0,0,1,1,0,0,2,2], np.int64), pads_same5))
def unet_onnx(x, ci, ti, bi, tag):
    def bn(y, i):
        p = 'batch_normalization' + ('' if i == 0 else '_%d' % i); o = nm('bn')
        nodes.append(h.make_node('BatchNormalization', [y, Wf(g(p+'/gamma')), Wf(g(p+'/beta')), Wf(g(p+'/moving_mean')), Wf(g(p+'/moving_variance'))], [o], epsilon=1e-3)); return o
    def cv(y, i):
        p = 'conv2d' + ('' if i == 0 else '_%d' % i); k = g(p+'/kernel').transpose(3, 2, 0, 1)
        yp = nm('pad'); nodes.append(h.make_node('Pad', [y, pads_same5], [yp], mode='constant'))
        o = nm('conv'); nodes.append(h.make_node('Conv', [yp, W(k), Wf(g(p+'/bias'))], [o], kernel_shape=[5,5], strides=[2,2])); return o
    def ct(y, i):
        p = 'conv2d_transpose' + ('' if i == 0 else '_%d' % i); k = g(p+'/kernel').transpose(3, 2, 0, 1)  # [kh,kw,out,in] -> [in,out,kh,kw]
        o = nm('convT'); nodes.append(h.make_node('ConvTranspose', [y, W(k), Wf(g(p+'/bias'))], [o], kernel_shape=[5,5], strides=[2,2], pads=[1,1,2,2])); return o
    def act(y, op, **kw): o = nm(op); nodes.append(h.make_node(op, [y], [o], **kw)); return o
    convs = []; y = x
    for j in range(6):
        c = cv(y, ci + j); convs.append(c); y = act(bn(c, bi + j), 'LeakyRelu', alpha=0.2)
    u = convs[5]
    for j in range(5):
        u = bn(act(ct(u, ti + j), 'Relu'), bi + 6 + j); o = nm('cat'); nodes.append(h.make_node('Concat', [convs[4 - j], u], [o], axis=1)); u = o
    u = bn(act(ct(u, ti + 5), 'Relu'), bi + 11)
    p = 'conv2d_%d' % (ci + 6); k = g(p+'/kernel').transpose(3, 2, 0, 1)
    c = nm('fin'); nodes.append(h.make_node('Conv', [u, W(k), Wf(g(p+'/bias'))], [c], kernel_shape=[4,4], dilations=[2,2], pads=[3,3,3,3]))
    s = act(c, 'Sigmoid'); nodes.append(h.make_node('Mul', [s, x], [tag]))
unet_onnx('mag', 0, 0, 0, 'vocals'); unet_onnx('mag', 7, 6, 12, 'accompaniment')
graph = h.make_graph(nodes, 'spleeter2', [h.make_tensor_value_info('mag', TP.FLOAT, [1, 2, 'T', 1024])],
    [h.make_tensor_value_info('vocals', TP.FLOAT, [1, 2, 'T', 1024]), h.make_tensor_value_info('accompaniment', TP.FLOAT, [1, 2, 'T', 1024])], inits)
model = h.make_model(graph, opset_imports=[h.make_opsetid('', 13)]); model.ir_version = 8
onnx.checker.check_model(model); onnx.save(model, '/home/claude/build/spl/spleeter2.onnx')
# Vergleich
import onnxruntime as ort
x = np.abs(np.random.randn(1, 128, 1024, 2).astype(np.float32)) * 3
rv = unet_tf(tf.constant(x), 0, 0, 0).numpy(); ra = unet_tf(tf.constant(x), 7, 6, 12).numpy()
s = ort.InferenceSession('/home/claude/build/spl/spleeter2.onnx'); ov, oa = s.run(None, {'mag': x.transpose(0, 3, 1, 2)})
print('max diff vocals', np.abs(ov.transpose(0, 2, 3, 1) - rv).max(), 'acc', np.abs(oa.transpose(0, 2, 3, 1) - ra).max(), 'ref max', rv.max())
